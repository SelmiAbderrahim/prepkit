import { and, eq, or, sql } from "drizzle-orm";
import { z } from "zod";
import { buildAttribution, sha256Hex } from "../../src/lib/prepkit/ingestion";
import {
  canonicalEditorialJson,
  type listingEditorial,
} from "../../src/lib/prepkit/listing-editorial";
import { listingData } from "../../src/lib/prepkit/listings";
import {
  CATEGORY_IDS,
  LICENSE_REGISTRY,
  PROGRAMMING_LANGUAGE_IDS,
  ROLE_IDS,
  SOURCE_REPOSITORY_REGISTRY,
  TOPIC_IDS,
} from "../../src/lib/prepkit/registries";
import { slugify } from "../../src/lib/prepkit/slugs";
import type { DB } from "../../src/server/db/client";
import * as schema from "../../src/server/db/schema";
import { writeListing } from "../../src/server/prepkit/listings";
import type { EditorialFile } from "./editorial";
import { readJson } from "./json-file";

/**
 * Reviewed listings from repositories that have no ingestion parser.
 *
 * `listing-acquisition.json` is self-contained: the reviewed classification,
 * the pinned provenance of each entry, and one licence text (plus any NOTICE)
 * per repository. `contentHash` binds provenance, classification and the
 * eight-locale editorial, so a change to any of them needs a new review.
 */
const hash = z.string().regex(/^[a-f0-9]{64}$/);
const commit = z.string().regex(/^[a-f0-9]{40}$/);
const classification = z
  .object({
    type: z.enum(["resource", "course", "book", "repo", "tool", "unknown"]),
    publisher: z.string().min(1).max(200).nullable(),
    categories: z.array(z.enum(CATEGORY_IDS)).max(10),
    roles: z.array(z.enum(ROLE_IDS)).max(11),
    topics: z.array(z.enum(TOPIC_IDS)).max(35),
    languages: z.array(z.enum(PROGRAMMING_LANGUAGE_IDS)).max(11),
    difficulty: z.literal("unknown"),
    priceModel: z.literal("unknown"),
    evidence: z.string().min(20).max(1500),
  })
  .strict();
const identity = z.object({
  sourceId: z.string(),
  sourceKey: z.string().startsWith("discovery:"),
});
const candidate = identity
  .extend({
    title: z.string().min(1),
    url: z.string().url(),
    sourceRepo: z.string().url(),
    sourceCommit: commit,
    sourcePath: z.string().min(1),
    sourceContentHash: hash,
    license: z.string().min(1),
    licenseHash: hash,
    contentHash: hash,
    lastSynced: z.string().datetime(),
    acquisitionMethod: z.enum(["github-api", "git"]),
    classification: z.literal("EMBED_WITH_ATTRIBUTION"),
  })
  // The remaining provenance fields take part in `contentHash` only.
  .passthrough();
type Candidate = z.infer<typeof candidate>;
const source = z
  .object({
    owner: z.string().min(1),
    repo: z.string().min(1),
    commit,
    licensePath: z.string().min(1),
    licenseId: z.string().min(1),
    licenseSha256: hash,
    creator: z.string().min(1),
    workTitle: z.string().min(1),
    licenseText: z.string().min(1),
    notice: z
      .object({ path: z.string(), sha256: hash, text: z.string().min(1) })
      .strict()
      .nullable(),
  })
  .strict();
export const acquisitionFile = z
  .object({
    version: z.literal(2),
    sources: z.record(source),
    entries: z
      .array(
        identity
          .extend({
            discoveryHash: hash,
            classification,
            contentHash: hash,
            review: z
              .object({
                status: z.enum(["pending", "approved", "staged"]),
                reviewedHash: hash.nullable(),
                reason: z.string().min(10).max(500),
              })
              .strict(),
            candidate,
          })
          .strict(),
      )
      .max(2500),
  })
  .strict();
const contentHash = (
  candidate: Candidate,
  facts: z.infer<typeof classification>,
  editorial: z.infer<typeof listingEditorial>,
) => {
  const { lastSynced: _stamp, ...provenance } = candidate;
  const { sourceContentHash: _binding, ...copy } = editorial;
  return sha256Hex(
    canonicalEditorialJson({
      provenance,
      classification: facts,
      editorial: copy,
    }),
  );
};

export const ACQUISITION_FILE = "data/prepkit-seed/listing-acquisition.json";
/** One source may supply at most two fifths of the reviewed additions. */
const SOURCE_SHARE = { part: 2, whole: 5 } as const;

/** Recheck every approved row and build the records to stage. Link health is
 * checked once for all rows, in `validateCatalogReview`. */
export async function readAcquisition(editorial: EditorialFile, raw?: unknown) {
  const file = acquisitionFile.parse(
    raw ??
      (await readJson(ACQUISITION_FILE, {
        version: 2,
        sources: {},
        entries: [],
      })),
  );
  const notes = new Map(
    editorial.entries.map((e) => [`${e.sourceId}:${e.sourceKey}`, e]),
  );
  const result = [];
  const seen = new Set<string>();
  for (const { candidate, ...row } of file.entries) {
    const key = `${row.sourceId}:${row.sourceKey}`;
    if (seen.has(key)) throw new Error("publication-duplicate-review");
    seen.add(key);
    const note = notes.get(key);
    if (
      !note ||
      candidate.sourceId !== row.sourceId ||
      candidate.sourceKey !== row.sourceKey ||
      candidate.contentHash !== row.discoveryHash ||
      note.contentHash !== row.contentHash ||
      note.editorial.sourceContentHash !== row.contentHash ||
      contentHash(candidate, row.classification, note.editorial) !==
        row.contentHash
    )
      throw new Error("publication-review-content-changed");
    if (row.review.status !== "approved") continue;
    if (row.review.reviewedHash !== row.contentHash)
      throw new Error("publication-exact-review-required");
    const recorded = file.sources[row.sourceId];
    const registered = SOURCE_REPOSITORY_REGISTRY.find(
      (item) => item.id === row.sourceId,
    );
    const license = LICENSE_REGISTRY.find((l) => l.id === candidate.license);
    if (
      !recorded ||
      !registered ||
      !license?.embeddable ||
      registered.classification !== "EMBED_WITH_ATTRIBUTION" ||
      registered.licenseId !== candidate.license ||
      registered.repositoryUrl !== candidate.sourceRepo ||
      candidate.sourceRepo !==
        `https://github.com/${recorded.owner}/${recorded.repo}` ||
      recorded.licenseId !== candidate.license ||
      recorded.commit !== candidate.sourceCommit ||
      recorded.licenseSha256 !== candidate.licenseHash ||
      sha256Hex(recorded.licenseText) !== recorded.licenseSha256
    )
      throw new Error("publication-license-not-cleared");
    if (
      recorded.notice &&
      sha256Hex(recorded.notice.text) !== recorded.notice.sha256
    )
      throw new Error("publication-license-notice-required");
    const sourceUrl = `${candidate.sourceRepo}/blob/${candidate.sourceCommit}/${candidate.sourcePath.split("/").map(encodeURIComponent).join("/")}`;
    const definition = {
      id: row.sourceId,
      owner: recorded.owner,
      repo: recorded.repo,
      branch: registered.defaultBranch,
      pinnedCommit: recorded.commit,
      licensePath: recorded.licensePath,
      licenseSha256: recorded.licenseSha256,
      licenseId: recorded.licenseId,
      classification: "EMBED_WITH_ATTRIBUTION" as const,
      section: "directory" as const,
      workTitle: recorded.workTitle,
      creator: recorded.creator,
      requiredNotice: null,
      fetchPaths: [candidate.sourcePath],
      fetchPattern: null,
      metadataPattern: null,
      maxFiles: 1,
      produces: "listing" as const,
      // An entry that is not the owned file itself is one link of a
      // collection: its facts come from the official GitHub API.
      modificationNote:
        candidate.url === sourceUrl
          ? "OD-3X-01: factual title and URL; PrepKit-authored editorial based on pinned headings and section structure. No source bodies, code, questions, solutions or linked works copied."
          : "OD-3X-01: license and attribution cover the collection's title/URL selection only. PrepKit-authored notes use official GitHub factual metadata; no linked repository content or license rights are reproduced or inferred.",
    };
    const attribution = buildAttribution(definition, {
      commit: candidate.sourceCommit,
      sourcePath: candidate.sourcePath,
      sourceUrl,
      contentHash: row.contentHash,
      licenseName: license.displayName,
      licenseUrl: license.licenseUrl,
      licenseText: recorded.licenseText,
      licenseSha256: candidate.licenseHash,
    });
    // Keep full license bytes in the immutable provenance/snapshot. The public
    // notice includes the license link, required attribution and any NOTICE;
    // permissive copyright notices that fit remain verbatim.
    if (recorded.licenseText.length > 2000)
      attribution.entity.notice = `${candidate.attributionParty}. ${license.displayName}. ${license.licenseUrl} Changes: PrepKit-authored editorial; source text not reproduced.`;
    if (recorded.notice)
      attribution.entity.notice += `\n${recorded.notice.text}`;
    const { topics, evidence: _evidence, ...facts } = row.classification;
    const data = listingData.parse({
      slug: `${slugify(candidate.title).slice(0, 65).replace(/-$/, "")}-${sha256Hex(key).slice(0, 12)}`,
      title: candidate.title,
      description: note.editorial.locales.en.summary,
      url: candidate.url,
      ...facts,
      tags: topics,
      priceMinor: null,
      currency: null,
      disclosure: null,
      sourceRepo: row.sourceId,
      sourceCommit: candidate.sourceCommit,
      license: candidate.license,
      lastSynced: candidate.lastSynced,
      contentMode: "derived",
      attribution: {
        ...attribution.entity,
        acquisitionMethod: candidate.acquisitionMethod,
      },
    });
    result.push({
      row,
      candidate,
      definition,
      data,
      attribution: attribution.payload,
      licenseText: recorded.licenseText,
      sourceUrl,
    });
  }
  const counts = new Map<string, number>();
  for (const { row } of result)
    counts.set(row.sourceId, (counts.get(row.sourceId) ?? 0) + 1);
  if (
    [...counts.values()].some(
      (n) => n * SOURCE_SHARE.whole > result.length * SOURCE_SHARE.part,
    )
  )
    throw new Error("publication-source-concentration");
  return result;
}
export type Acquisition = Awaited<ReturnType<typeof readAcquisition>>;

/** Add-only, admin-scoped and transactional. Existing identities are immutable. */
export async function stageAcquisition(
  db: DB,
  actorId: string,
  records: Acquisition,
) {
  await db.execute(
    sql`select pg_advisory_xact_lock(hashtext('prepkit:listing-acquisition'))`,
  );
  if (!records.length) return;
  const [publicCount] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(schema.listings)
    .where(eq(schema.listings.status, "approved"));
  const [alreadyPublic] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(schema.derivedRecords)
    .innerJoin(
      schema.listings,
      eq(schema.derivedRecords.entityId, schema.listings.id),
    )
    .where(
      and(
        eq(schema.derivedRecords.entityType, "listing"),
        eq(schema.listings.status, "approved"),
        or(
          ...records.map((r) =>
            and(
              eq(schema.derivedRecords.sourceRepo, r.row.sourceId),
              eq(schema.derivedRecords.sourceKey, r.row.sourceKey),
            ),
          ),
        ),
      ),
    );
  if ((publicCount?.n ?? 0) + records.length - (alreadyPublic?.n ?? 0) > 2500)
    throw new Error("publication-listing-ceiling");
  for (const record of records) {
    const { row, data, candidate } = record;
    const [prior] = await db
      .select()
      .from(schema.derivedRecords)
      .where(
        and(
          eq(schema.derivedRecords.sourceRepo, row.sourceId),
          eq(schema.derivedRecords.sourceKey, row.sourceKey),
        ),
      );
    if (prior) {
      if (
        prior.state !== "active" ||
        prior.entityType !== "listing" ||
        prior.contentHash !== row.contentHash ||
        prior.sourceCommit !== candidate.sourceCommit
      )
        throw new Error("publication-existing-identity-changed");
      continue;
    }
    const existing = await db
      .select({ id: schema.listings.id })
      .from(schema.listings)
      .where(
        or(
          eq(schema.listings.url, data.url),
          eq(schema.listings.slug, data.slug),
        ),
      );
    if (existing.length) throw new Error("publication-existing-url-or-slug");
    const [run] = await db
      .insert(schema.ingestionRuns)
      .values({
        source: "repository",
        sourceRepo: row.sourceId,
        pinnedCommit: candidate.sourceCommit,
        licenseSha256: candidate.licenseHash,
        trigger: "cli",
        status: "queued",
        requestedBy: actorId,
      })
      .returning({ id: schema.ingestionRuns.id });
    if (!run) throw new Error("publication-run-missing");
    await db
      .update(schema.ingestionRuns)
      .set({ status: "running", startedAt: new Date() })
      .where(eq(schema.ingestionRuns.id, run.id));
    const created = await writeListing(db, {
      action: "create",
      actorId,
      idempotencyKey: `discovery:${row.contentHash}`,
      reason: row.review.reason,
      data,
    });
    await db.insert(schema.derivedRecords).values({
      sourceRepo: row.sourceId,
      sourceKey: row.sourceKey,
      entityType: "listing",
      entityId: created.id,
      sourceCommit: candidate.sourceCommit,
      sourcePath: candidate.sourcePath,
      license: candidate.license,
      lastSynced: new Date(candidate.lastSynced),
      contentHash: row.contentHash,
      section: "directory",
      state: "active",
      attribution: record.attribution,
      lastRunId: run.id,
    });
    await db
      .insert(schema.sourceLicenseSnapshots)
      .values({
        sourceRepo: row.sourceId,
        commit: candidate.sourceCommit,
        licensePath: record.definition.licensePath,
        sha256: candidate.licenseHash,
        licenseText: record.licenseText,
      })
      .onConflictDoNothing();
    await db
      .update(schema.ingestionRuns)
      .set({ status: "succeeded", insertedCount: 1, finishedAt: new Date() })
      .where(eq(schema.ingestionRuns.id, run.id));
  }
}
