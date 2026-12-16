import { and, eq, inArray, isNull } from "drizzle-orm";
import { z } from "zod";
import launchPages from "../../data/prepkit-seed/launch-pages.json";
import { questionData } from "../../src/lib/prepkit/companies";
import {
  INGESTION_SOURCES,
  INGESTION_SOURCE_IDS,
  hashRecord,
  sourceFileUrl,
} from "../../src/lib/prepkit/ingestion";
import { parseSource } from "../../src/lib/prepkit/ingestion-parsers";
import { listingEditorial } from "../../src/lib/prepkit/listing-editorial";
import { listingData } from "../../src/lib/prepkit/listings";
import type { DB } from "../../src/server/db/client";
import * as schema from "../../src/server/db/schema";
import {
  acquireSource,
  runIngestionJobs,
} from "../../src/server/prepkit/ingestion";
import { createRecordedFetcher } from "../../src/server/prepkit/ingestion-fetch";
import { editorialHash } from "../../src/server/prepkit/listing-editorial";
import { writeRoadmap } from "../../src/server/prepkit/roadmap-editor";
import {
  type CatalogReview,
  type Identity,
  catalogReview,
  identity,
} from "./catalog-review";
import { type EditorialFile, applyCatalogEditorial } from "./editorial";
import { type ApprovedRecord, importSeed } from "./import";
import {
  type Acquisition,
  readAcquisition,
  stageAcquisition,
} from "./listing-acquisition";
import type { BackfillFile } from "./listing-backfill";
import {
  applyListingBackfill,
  backfillEvidence,
} from "./listing-backfill-apply";
import { canonicalUrl, digest } from "./seed-evidence";

export { catalogReview, type CatalogReview } from "./catalog-review";
function acquisitionUrl(acquisition: Acquisition, entry: Identity) {
  return acquisition.find(
    (r) =>
      r.row.sourceId === entry.sourceId && r.row.sourceKey === entry.sourceKey,
  )?.sourceUrl;
}
const key = (entry: Identity) => `${entry.sourceId}:${entry.sourceKey}`;
const launchPageIds = new Set(launchPages.map((page) => page.id));
function listingLaunchPages(data: z.infer<typeof listingData>) {
  const categoryPages: Record<string, string> = {
    algorithms: "best-coding",
    "data-structures": "best-coding",
    "system-design": "best-system-design",
    "data-engineering": "best-data-engineering",
    behavioral: "best-behavioral",
  };
  const languages = data.languages.map((language) =>
    language === "cplusplus" ? "cpp" : language,
  );
  return [
    ...new Set([
      ...data.categories.map((category) => categoryPages[category]),
      ...languages.flatMap((language) => [
        `language-${language}`,
        `best-${language}`,
      ]),
      ...data.tags.map((topic) => `topic-${topic}`),
    ]),
  ]
    .filter((page): page is string => !!page && launchPageIds.has(page))
    .sort();
}

/** Reacquired source identities must match exactly; review cannot alter provenance. */
export function validateCatalogReview(
  raw: unknown,
  expected: readonly Identity[],
  now = new Date(),
): CatalogReview {
  const manifest = catalogReview.parse(raw);
  const identities = new Map(expected.map((entry) => [key(entry), entry]));
  const seen = new Set<string>();
  if (manifest.entries.length !== expected.length)
    throw new Error("catalog-source-mismatch");
  for (const entry of manifest.entries) {
    const current = identities.get(key(entry));
    if (
      !current ||
      seen.has(key(entry)) ||
      Object.keys(identity.shape).some(
        (field) =>
          entry[field as keyof Identity] !== current[field as keyof Identity],
      )
    )
      throw new Error("catalog-source-mismatch");
    seen.add(key(entry));
    if (entry.review.status === "approved") {
      const link = entry.link;
      const age = link ? now.getTime() - Date.parse(link.checkedAt) : -1;
      if (
        !link ||
        link.status !== "healthy" ||
        link.reviewRequired ||
        !link.httpStatus ||
        link.httpStatus < 200 ||
        link.httpStatus >= 300 ||
        link.url !== entry.url ||
        age < 0 ||
        age > 30 * 86400000
      )
        throw new Error("catalog-link-review-required");
      if (canonicalUrl(entry.url) !== entry.url)
        throw new Error("catalog-canonical-review-required");
    }
  }
  return manifest;
}

/** Exact reviewed hashes also gate ordinary ingestion entrypoints. */
export function approvedCatalogHashes(manifest: CatalogReview) {
  return new Map(
    INGESTION_SOURCE_IDS.map((sourceId) => [
      sourceId,
      new Map(
        manifest.entries
          .filter(
            (entry) =>
              entry.sourceId === sourceId && entry.review.status === "approved",
          )
          .map((entry) => [entry.sourceKey, entry.contentHash]),
      ),
    ]),
  );
}

/** Hash-verified recordings include complete allowed files, license snapshots and tree metadata. */
export async function readRepositoryCatalog(
  recordings: string,
  editorial?: EditorialFile,
) {
  const fetcher = createRecordedFetcher(recordings);
  const entries: Identity[] = [];
  const sources = [];
  for (const sourceId of INGESTION_SOURCE_IDS) {
    const definition = INGESTION_SOURCES[sourceId];
    const acquired = await acquireSource(definition, fetcher);
    const parsed = parseSource(sourceId, acquired);
    for (const record of parsed.records)
      entries.push({
        sourceId,
        sourceKey: record.key,
        kind: record.kind,
        contentHash: hashRecord(record),
        title: record.title,
        url:
          record.kind === "listing"
            ? record.url
            : record.kind === "question"
              ? record.externalUrl
              : sourceFileUrl(definition, acquired.commit, record.sourcePath),
      });
    sources.push({
      sourceId,
      commit: acquired.commit,
      licenseHash: acquired.licenseSha256,
      files: acquired.snapshots,
      rejections: parsed.rejections,
    });
  }
  const acquisition = editorial?.entries.some((e) =>
    e.sourceKey.startsWith("discovery:"),
  )
    ? await readAcquisition(editorial)
    : [];
  for (const { row, candidate } of acquisition)
    entries.push({
      sourceId: row.sourceId,
      sourceKey: row.sourceKey,
      kind: "listing",
      contentHash: row.contentHash,
      title: candidate.title,
      url: candidate.url,
    });
  return { entries, sources, acquisition };
}

/** Seed repositories first, then use their owning editorial services to approve reviewed records.
 * All source syncs and publication writes share one outer transaction, including dry-run rollback. */
export async function importRepositoryCatalog(
  db: DB,
  actorId: string,
  raw: unknown,
  recordings: string,
  options: {
    dryRun?: boolean;
    now?: Date;
    editorial?: EditorialFile;
    /** Content-depth 2026-12-10: the exact-hash reviewed field backfill
     * (`approvedBackfill`), or null when none is approved. */
    backfill?: BackfillFile | null;
  } = {},
) {
  z.string().uuid().parse(actorId);
  const now = options.now ?? new Date();
  const source = await readRepositoryCatalog(recordings, options.editorial);
  const manifest = validateCatalogReview(raw, source.entries, now);
  const rollback = new Error("catalog-dry-run-rollback");
  let result:
    | {
        sync: Awaited<ReturnType<typeof runIngestionJobs>>;
        publication: Awaited<ReturnType<typeof importSeed>>;
        roadmapsApproved: number;
        duplicateReferences: number;
        approved: ApprovedRecord[];
        editorial: Awaited<ReturnType<typeof applyCatalogEditorial>>;
        backfill: Awaited<ReturnType<typeof applyListingBackfill>>;
      }
    | undefined;
  try {
    await db.transaction(async (tx) => {
      const scoped = tx as unknown as DB;
      const [actor] = await tx
        .select()
        .from(schema.memberRoles)
        .where(eq(schema.memberRoles.userId, actorId))
        .for("share");
      if (actor?.role !== "admin") throw new Error("seed-admin-required");
      const sync = await runIngestionJobs(
        scoped,
        INGESTION_SOURCE_IDS.map((sourceId) => ({
          sourceId,
          trigger: "cli",
          attempt: 1,
        })),
        {
          fetcher: createRecordedFetcher(recordings),
          backoffMs: 1,
          now: () => now,
          reviewedHashesBySource: approvedCatalogHashes(manifest),
        },
      );
      if (
        sync.some(
          (outcome) =>
            outcome.status !== "succeeded" || outcome.counts.retired > 0,
        )
      )
        throw new Error("catalog-sync-review-required");
      // Only exact reviewed discovery rows in the validated manifest may stage.
      const additions = source.acquisition.filter((record) =>
        manifest.entries.some(
          (e) =>
            e.sourceId === record.row.sourceId &&
            e.sourceKey === record.row.sourceKey &&
            e.review.status === "approved",
        ),
      );
      if (additions.length !== source.acquisition.length)
        throw new Error("catalog-acquisition-review-required");
      await stageAcquisition(scoped, actorId, additions);
      // Reviewed field backfill and the unknown-level correction run before
      // the export below, so approved.json and the rows agree exactly.
      const backfill = await applyListingBackfill(
        scoped,
        actorId,
        options.backfill ?? null,
        manifest,
      );
      const backfillEntries = new Map(
        (options.backfill?.entries ?? []).map((e) => [
          `${e.sourceId}:${e.sourceKey}`,
          e,
        ]),
      );
      const joins = {
        categories: await tx.select().from(schema.listingCategories),
        tags: await tx.select().from(schema.listingTags),
        roles: await tx.select().from(schema.listingRoles),
        languages: await tx.select().from(schema.listingLanguages),
      };
      const approved: ApprovedRecord[] = [];
      let roadmapsApproved = 0;
      let duplicateReferences = 0;
      for (const entry of manifest.entries) {
        if (entry.review.status !== "approved") continue;
        const [derived] = await tx
          .select()
          .from(schema.derivedRecords)
          .where(
            and(
              eq(schema.derivedRecords.sourceRepo, entry.sourceId),
              eq(schema.derivedRecords.sourceKey, entry.sourceKey),
            ),
          );
        // The question aggregate deliberately deduplicates across repositories.
        if (!derived) {
          if (entry.kind !== "question")
            throw new Error("catalog-target-missing");
          const [other] = await tx
            .select({ sourceRepo: schema.questions.sourceRepo })
            .from(schema.questions)
            .innerJoin(
              schema.derivedRecords,
              and(
                eq(schema.derivedRecords.entityId, schema.questions.id),
                eq(schema.derivedRecords.entityType, "question"),
                eq(schema.derivedRecords.state, "active"),
              ),
            )
            .where(
              and(
                eq(schema.questions.externalUrl, entry.url),
                isNull(schema.questions.body),
              ),
            );
          if (!other || other.sourceRepo === entry.sourceId)
            throw new Error("catalog-target-missing");
          duplicateReferences++;
          continue;
        }
        if (
          derived.state !== "active" ||
          derived.contentHash !== entry.contentHash
        )
          throw new Error("catalog-derived-mismatch");
        if (entry.kind === "roadmap") {
          const [row] = await tx
            .select()
            .from(schema.roadmaps)
            .where(eq(schema.roadmaps.id, derived.entityId));
          if (!row) throw new Error("catalog-roadmap-missing");
          if (row.status !== "approved") {
            await writeRoadmap(scoped, {
              action: "update",
              actorId,
              id: row.id,
              version: row.version,
              idempotencyKey: `catalog:${entry.contentHash}:${row.id}:${row.version}`,
              reason: entry.review.reason,
              data: {
                roleId: row.roleId,
                topicId: row.topicId,
                status: "approved",
              },
            });
            roadmapsApproved++;
          }
          continue;
        }
        if (!entry.link) throw new Error("catalog-link-review-required");
        const fieldBackfill =
          entry.kind === "listing"
            ? backfillEvidence(backfillEntries.get(key(entry)))
            : undefined;
        const sourceFacts = {
          sourcePath: derived.sourcePath,
          recordHash: entry.contentHash,
          ...(fieldBackfill ? { fieldBackfill } : {}),
        };
        const evidence = {
          sourceUrl:
            acquisitionUrl(source.acquisition, entry) ??
            sourceFileUrl(
              INGESTION_SOURCES[
                entry.sourceId as (typeof INGESTION_SOURCE_IDS)[number]
              ],
              derived.sourceCommit,
              derived.sourcePath,
            ),
          fetchedAt: now.toISOString(),
          acquisitionMethod:
            source.acquisition.find(
              (r) =>
                r.row.sourceId === entry.sourceId &&
                r.row.sourceKey === entry.sourceKey,
            )?.candidate.acquisitionMethod ?? ("github-api" as const),
          contentHash: digest(JSON.stringify(sourceFacts)),
          usageBasis: "licensed" as const,
          reviewedAt: now.toISOString(),
          reason: entry.review.reason,
          linkCheckedAt: entry.link.checkedAt,
          linkStatus: "healthy" as const,
          launchPages: [] as string[],
          sourceFacts,
        };
        if (entry.kind === "listing") {
          const [row] = await tx
            .select()
            .from(schema.listings)
            .where(eq(schema.listings.id, derived.entityId));
          if (!row) throw new Error("catalog-listing-missing");
          const data = listingData.parse({
            slug: row.slug,
            title: row.title,
            description: row.description,
            // A recorded publisher (OD-3X-01 or the reviewed backfill) is
            // exported; older repository rows keep their omitted field.
            ...(entry.sourceKey.startsWith("discovery:") ||
            row.publisher !== null
              ? { publisher: row.publisher }
              : {}),
            url: row.url,
            type: row.type,
            difficulty: row.difficulty,
            priceModel: row.priceModel,
            priceMinor: row.priceMinor,
            currency: row.currency,
            featured: row.featured,
            sponsored: row.sponsored,
            disclosure: row.disclosure,
            promotionEndsAt: row.promotionEndsAt?.toISOString() ?? null,
            sourceRepo: row.sourceRepo,
            sourceCommit: row.sourceCommit,
            license: row.license,
            lastSynced: row.lastSynced?.toISOString() ?? null,
            contentMode: row.contentMode,
            attribution: row.attribution,
            categories: joins.categories
              .filter((j) => j.listingId === row.id)
              .map((j) => j.categoryId)
              .sort(),
            tags: joins.tags
              .filter((j) => j.listingId === row.id)
              .map((j) => j.topicId)
              .sort(),
            roles: joins.roles
              .filter((j) => j.listingId === row.id)
              .map((j) => j.roleId)
              .sort(),
            languages: joins.languages
              .filter((j) => j.listingId === row.id)
              .map((j) => j.languageId)
              .sort(),
          });
          evidence.launchPages = listingLaunchPages(data);
          approved.push({ kind: "listing", data, evidence });
        } else {
          const [row] = await tx
            .select()
            .from(schema.questions)
            .where(eq(schema.questions.id, derived.entityId));
          if (!row) throw new Error("catalog-question-missing");
          const data = questionData.parse({
            slug: row.slug,
            title: row.title,
            body: row.body,
            topicId: row.topicId,
            patternId: row.patternId,
            difficulty: row.difficulty,
            externalUrl: row.externalUrl,
            source: row.source,
            sourceRepo: row.sourceRepo,
            sourceCommit: row.sourceCommit,
            license: row.license,
            lastSynced: row.lastSynced?.toISOString() ?? null,
            attribution: row.attribution,
            listMemberships: row.listMemberships,
            status: "approved",
          });
          evidence.launchPages = launchPageIds.has(`topic-${data.topicId}`)
            ? [`topic-${data.topicId}`]
            : [];
          approved.push({ kind: "question", data, evidence });
        }
      }
      const publication = await importSeed(scoped, actorId, approved, { now });
      // Reviewed editorial is applied after publication in the same
      // transaction, so a dry run rolls it back with everything else.
      const editorial = await applyCatalogEditorial(
        scoped,
        actorId,
        options.editorial ?? { version: 1, entries: [] },
        manifest,
      );
      result = {
        sync,
        publication,
        roadmapsApproved,
        duplicateReferences,
        approved,
        editorial,
        backfill,
      };
      if (options.dryRun) throw rollback;
    });
  } catch (error) {
    if (error !== rollback) throw error;
  }
  if (!result) throw new Error("catalog-import-failed");
  return result;
}

/** Reconciles the review manifest, approved.json, and one database by source
 * identity. Historical approvals stay public but are not counted as reviewed. */
export async function catalogInventory(
  db: DB,
  raw: unknown,
  approvedRaw: unknown,
  editorial: EditorialFile = { version: 1, entries: [] },
) {
  const manifest = catalogReview.parse(raw);
  const approved = z
    .array(z.object({ data: listingData }).passthrough())
    .parse(approvedRaw);
  const derived = await db.select().from(schema.derivedRecords);
  const byKey = new Map(
    derived.map((d) => [`${d.sourceRepo}:${d.sourceKey}`, d]),
  );
  const ids = (type: string) =>
    derived.filter((d) => d.entityType === type).map((d) => d.entityId);
  const entities = new Map<
    string,
    { slug: string; status: string; url: string | null }
  >();
  for (const row of await db
    .select({
      id: schema.listings.id,
      slug: schema.listings.slug,
      status: schema.listings.status,
      url: schema.listings.url,
    })
    .from(schema.listings)
    .where(inArray(schema.listings.id, ids("listing"))))
    entities.set(row.id, row);
  for (const row of await db
    .select({
      id: schema.questions.id,
      slug: schema.questions.slug,
      status: schema.questions.status,
      url: schema.questions.externalUrl,
    })
    .from(schema.questions)
    .where(inArray(schema.questions.id, ids("question"))))
    entities.set(row.id, row);
  for (const row of await db
    .select({
      id: schema.roadmaps.id,
      slug: schema.roadmaps.slug,
      status: schema.roadmaps.status,
    })
    .from(schema.roadmaps)
    .where(inArray(schema.roadmaps.id, ids("roadmap"))))
    entities.set(row.id, { ...row, url: null });
  const approvedByUrl = new Map(approved.map((r) => [r.data.url, r.data]));
  const problems: string[] = [];
  const summary: Record<string, number> = {};
  const entries = manifest.entries.map((entry) => {
    const d = byKey.get(key(entry));
    const row = d ? entities.get(d.entityId) : undefined;
    const reviewed = entry.review.status === "approved";
    let group: string;
    if (!d || !row) {
      // Cross-repository question duplicates are owned by another source record.
      group = entry.kind === "question" ? "duplicate-reference" : "missing";
      if (group === "missing") problems.push(`missing:${key(entry)}`);
    } else if (reviewed) {
      group = "current-reviewed";
      if (row.status !== "approved" || d.contentHash !== entry.contentHash)
        problems.push(`reviewed-not-published:${key(entry)}`);
      const published =
        entry.kind === "listing" && row.url
          ? approvedByUrl.get(row.url)
          : undefined;
      if (
        entry.kind === "listing" &&
        (published?.slug !== row.slug ||
          published?.sourceCommit !== d.sourceCommit)
      )
        problems.push(`approved-json-mismatch:${key(entry)}`);
    } else
      group = row.status === "approved" ? "historical-approved" : "pending";
    summary[`${entry.kind}:${group}`] =
      (summary[`${entry.kind}:${group}`] ?? 0) + 1;
    return {
      sourceId: entry.sourceId,
      sourceKey: entry.sourceKey,
      kind: entry.kind,
      review: entry.review.status,
      group,
      contentHash: entry.contentHash,
      databaseHashMatches: d ? d.contentHash === entry.contentHash : null,
      entityId: d?.entityId ?? null,
      slug: row?.slug ?? null,
      url: row?.url ?? null,
      status: row?.status ?? null,
      sourceCommit: d?.sourceCommit ?? null,
      license: d?.license ?? null,
    };
  });
  const reviewedListings = manifest.entries.filter(
    (e) => e.kind === "listing" && e.review.status === "approved",
  ).length;
  if (approved.length !== reviewedListings)
    problems.push("approved-json-count");
  const known = new Set(manifest.entries.map(key));
  const outside = derived.filter(
    (d) => !known.has(`${d.sourceRepo}:${d.sourceKey}`),
  );
  // Prompt 60: every reviewed editorial for an approved identity must be
  // stored byte-for-byte (by canonical hash) on its published listing.
  const reviewedKeys = new Set(
    manifest.entries
      .filter((e) => e.review.status === "approved")
      .map((e) => key(e)),
  );
  const editorialRows = new Map(
    (
      await db
        .select({
          id: schema.listings.id,
          editorial: schema.listings.editorial,
        })
        .from(schema.listings)
        .where(inArray(schema.listings.id, ids("listing")))
    ).map((row) => [row.id, row.editorial]),
  );
  let editorialCurrent = 0;
  for (const entry of editorial.entries) {
    const id = `${entry.sourceId}:${entry.sourceKey}`;
    if (!reviewedKeys.has(id)) continue;
    const d = byKey.get(id);
    const stored = d ? editorialRows.get(d.entityId) : undefined;
    const parsed = listingEditorial.safeParse(stored);
    if (
      !parsed.success ||
      editorialHash(parsed.data) !== editorialHash(entry.editorial)
    )
      problems.push(`editorial-not-current:${id}`);
    else editorialCurrent++;
  }
  summary["listing:editorial-current"] = editorialCurrent;
  return {
    version: 1,
    summary: Object.fromEntries(Object.entries(summary).sort()),
    derivedRecordsOutsideManifest: outside.length,
    problems,
    entries,
  };
}
