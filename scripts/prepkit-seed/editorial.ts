import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import {
  INGESTION_SOURCES,
  type INGESTION_SOURCE_IDS,
} from "../../src/lib/prepkit/ingestion";
import { listingEditorial } from "../../src/lib/prepkit/listing-editorial";
import { SOURCE_REPOSITORY_REGISTRY } from "../../src/lib/prepkit/registries";
import type { DB } from "../../src/server/db/client";
import * as schema from "../../src/server/db/schema";
import {
  editorialHash,
  writeListingEditorial,
} from "../../src/server/prepkit/listing-editorial";
import { SEED_EDITORIAL_MAX_ENTRIES } from "./import";
import type { CatalogReview } from "./repository-catalog";

/** Behavioral competency IDs used by the prompt 60 coverage matrix. */
export const BEHAVIORAL_COMPETENCIES = [
  "experience-motivation",
  "star-structure",
  "collaboration",
  "conflict",
  "ownership",
  "leadership",
  "failure-learning",
  "feedback",
  "ambiguity-prioritization",
  "communication",
  "impact-judgment",
  "integrity-inclusion",
] as const;

export const editorialFile = z
  .object({
    version: z.literal(1),
    entries: z
      .array(
        z
          .object({
            sourceId: z
              .string()
              .refine((id) =>
                SOURCE_REPOSITORY_REGISTRY.some((s) => s.id === id),
              ),
            sourceKey: z.string().min(1),
            contentHash: z.string().regex(/^[a-f0-9]{64}$/),
            competencies: z.array(z.enum(BEHAVIORAL_COMPETENCIES)).max(12),
            dispositionReason: z.string().min(3).max(500),
            // An editorial revision must name the exact stored review it
            // replaces. Ordinary imports cannot overwrite an editor's work.
            replacesEditorialHash: z
              .string()
              .regex(/^[a-f0-9]{64}$/)
              .optional(),
            editorial: listingEditorial,
          })
          .strict(),
      )
      .max(SEED_EDITORIAL_MAX_ENTRIES),
  })
  .strict();
export type EditorialFile = z.infer<typeof editorialFile>;

const sha256 = (bytes: Uint8Array) =>
  createHash("sha256").update(bytes).digest("hex");

/** Every claim must cite an allowed file of its own source, byte-for-byte as
 * recorded at the pinned commit. A hand-edited hash or path fails closed. */
export async function verifyEditorialEvidence(
  file: EditorialFile,
  recordings: string,
) {
  const seen = new Set<string>();
  const cache = new Map<string, string>();
  for (const entry of file.entries) {
    const id = `${entry.sourceId}:${entry.sourceKey}`;
    if (seen.has(id)) throw new Error(`editorial-duplicate:${id}`);
    seen.add(id);
    if (entry.editorial.sourceContentHash !== entry.contentHash)
      throw new Error(`editorial-hash-binding:${id}`);
    // Discovery notes are validated against OD-3X-01 path amendments, exact
    // pinned bytes and heading locators by readAcquisition before publication.
    if (entry.sourceKey.startsWith("discovery:")) continue;
    const definition =
      INGESTION_SOURCES[
        entry.sourceId as (typeof INGESTION_SOURCE_IDS)[number]
      ];
    if (!definition) throw new Error(`editorial-evidence-source:${id}`);
    for (const item of entry.editorial.evidence) {
      const allowed =
        definition.fetchPaths.includes(item.path) ||
        !!definition.fetchPattern?.test(item.path);
      if (!allowed) throw new Error(`editorial-evidence-path:${id}`);
      const key = `${entry.sourceId}:${item.path}`;
      let digest = cache.get(key);
      if (!digest) {
        digest = sha256(
          new Uint8Array(
            await readFile(
              join(
                recordings,
                entry.sourceId,
                definition.pinnedCommit,
                "files",
                item.path,
              ),
            ),
          ),
        );
        cache.set(key, digest);
      }
      if (digest !== item.sha256)
        throw new Error(`editorial-evidence-hash:${id}`);
    }
  }
  return file;
}

export async function readEditorialFile(path: string, recordings: string) {
  let raw: unknown;
  try {
    raw = JSON.parse(await readFile(path, "utf8"));
  } catch (error) {
    if ((error as { code?: string }).code === "ENOENT")
      return { version: 1 as const, entries: [] };
    throw error;
  }
  return verifyEditorialEvidence(editorialFile.parse(raw), recordings);
}

/** Export stored reviews, never the older prose in the seed template. The
 * template supplies reviewer-only competency/disposition metadata. A missing
 * identity or stale source binding fails the entire export rather than
 * quietly dropping work or making stale text publishable on a fresh clone.
 */
export async function exportCatalogEditorial(
  database: DB,
  template: EditorialFile,
  manifest: CatalogReview,
  recordings: string,
): Promise<EditorialFile> {
  const approved = new Map(
    manifest.entries
      .filter(
        (entry) =>
          entry.kind === "listing" && entry.review.status === "approved",
      )
      .map((entry) => [`${entry.sourceId}:${entry.sourceKey}`, entry]),
  );
  const metadata = new Map(
    template.entries.map((entry) => [
      `${entry.sourceId}:${entry.sourceKey}`,
      entry,
    ]),
  );
  if (metadata.size !== template.entries.length)
    throw new Error("editorial-export-duplicate");
  const result = await database.transaction(
    async (tx) => {
      const rows = await tx
        .select({ derived: schema.derivedRecords, listing: schema.listings })
        .from(schema.derivedRecords)
        .innerJoin(
          schema.listings,
          eq(schema.listings.id, schema.derivedRecords.entityId),
        )
        .where(eq(schema.derivedRecords.entityType, "listing"));
      const entries: EditorialFile["entries"] = [];
      const seen = new Set<string>();
      for (const { derived, listing } of rows) {
        const key = `${derived.sourceRepo}:${derived.sourceKey}`;
        const review = approved.get(key);
        if (!review) continue;
        const prior = metadata.get(key);
        if (listing.editorial === null && !prior) continue;
        if (!prior) throw new Error("editorial-export-metadata-missing");
        const parsed = listingEditorial.safeParse(listing.editorial);
        if (
          seen.has(key) ||
          !parsed.success ||
          derived.state !== "active" ||
          listing.status !== "approved" ||
          derived.contentHash !== review.contentHash ||
          prior.contentHash !== review.contentHash ||
          listing.attribution.contentHash !== review.contentHash ||
          parsed.data.sourceContentHash !== review.contentHash
        )
          throw new Error("editorial-export-stale");
        seen.add(key);
        // A snapshot can initialize an empty database or replay against the
        // same stored review. It cannot authorize replacement of another one.
        const { replacesEditorialHash: _predecessor, ...entry } = prior;
        entries.push({ ...entry, editorial: parsed.data });
      }
      for (const key of metadata.keys())
        if (approved.has(key) && !seen.has(key))
          throw new Error("editorial-export-missing");
      entries.sort((a, b) => {
        const left = `${a.sourceId}:${a.sourceKey}`;
        const right = `${b.sourceId}:${b.sourceKey}`;
        return left < right ? -1 : left > right ? 1 : 0;
      });
      return editorialFile.parse({ version: 1, entries });
    },
    { isolationLevel: "repeatable read", accessMode: "read only" },
  );
  return verifyEditorialEvidence(result, recordings);
}

/**
 * Applies reviewed editorial inside the caller's catalog transaction. Only
 * approved manifest identities are eligible, and the derived record and the
 * listing's attribution must still carry the exact reviewed content hash.
 * An identical stored editorial is left untouched, so replay is a no-op.
 */
export async function applyCatalogEditorial(
  tx: DB,
  actorId: string,
  file: EditorialFile,
  manifest: CatalogReview,
) {
  const approved = new Map(
    manifest.entries
      .filter((entry) => entry.review.status === "approved")
      .map((entry) => [`${entry.sourceId}:${entry.sourceKey}`, entry]),
  );
  const counts = { enriched: 0, unchanged: 0, notApproved: 0 };
  for (const entry of file.entries) {
    const reviewed = approved.get(`${entry.sourceId}:${entry.sourceKey}`);
    if (!reviewed || reviewed.kind !== "listing") {
      counts.notApproved++;
      continue;
    }
    if (reviewed.contentHash !== entry.contentHash)
      throw new Error("catalog-editorial-mismatch");
    const [derived] = await tx
      .select()
      .from(schema.derivedRecords)
      .where(
        and(
          eq(schema.derivedRecords.sourceRepo, entry.sourceId),
          eq(schema.derivedRecords.sourceKey, entry.sourceKey),
        ),
      );
    if (
      !derived ||
      derived.state !== "active" ||
      derived.entityType !== "listing" ||
      derived.contentHash !== entry.contentHash
    )
      throw new Error("catalog-editorial-mismatch");
    const [listing] = await tx
      .select()
      .from(schema.listings)
      .where(eq(schema.listings.id, derived.entityId))
      .for("update");
    if (!listing || listing.attribution.contentHash !== entry.contentHash)
      throw new Error("catalog-editorial-mismatch");
    const hash = editorialHash(entry.editorial);
    const current = listingEditorial.safeParse(listing.editorial);
    if (current.success && editorialHash(current.data) === hash) {
      counts.unchanged++;
      continue;
    }
    if (listing.editorial !== null) {
      if (
        !current.success ||
        entry.replacesEditorialHash !== editorialHash(current.data) ||
        Date.parse(entry.editorial.reviewedAt) <=
          Date.parse(current.data.reviewedAt)
      )
        throw new Error("catalog-editorial-conflict");
    }
    await writeListingEditorial(tx, {
      actorId,
      listingId: listing.id,
      version: listing.version,
      idempotencyKey: `catalog-editorial:${hash}:${listing.id}:${listing.version}`,
      reason: `Reviewed PrepKit editorial: ${entry.dispositionReason}`.slice(
        0,
        500,
      ),
      editorial: entry.editorial,
    });
    counts.enriched++;
  }
  return counts;
}
