import { z } from "zod";
import { sha256Hex } from "../../src/lib/prepkit/ingestion";
import {
  LISTING_TYPE_IDS,
  PROGRAMMING_LANGUAGE_IDS,
  ROLE_IDS,
  TOPIC_IDS,
} from "../../src/lib/prepkit/registries";

/**
 * Reviewed facts the source parsers leave empty: publisher, type, difficulty
 * and extra topic, role and language associations.
 *
 * The layer never changes a source record, so repository content hashes and
 * the editorial bindings on them stay valid. Each value names its rule and the
 * pinned evidence it reads (path, commit, file hash, line or heading). The file
 * applies only at its exact reviewed hash.
 */
export const BACKFILL_FILE = "data/prepkit-seed/listing-field-backfill.json";
export const BACKFILL_RUN = "content-depth-2026-12-10";
/** Audit reason on every row the import changes through this layer. */
export const BACKFILL_REASON =
  "Content-depth backfill 2026-12-10: reviewed, evidence-bound publisher, type, difficulty and taxonomy facts (listing-field-backfill.json). Provenance, attribution and licensed text are unchanged.";

const hash = z.string().regex(/^[a-f0-9]{64}$/);
const evidence = z
  .object({
    rule: z.string().min(3).max(60),
    path: z.string().min(1).max(300),
    commit: z.string().regex(/^[a-f0-9]{40}$/),
    fileSha256: hash.nullable(),
    line: z.number().int().positive().nullable(),
    /** Heading text, credit or API locator; metadata only, never a body. */
    locator: z.string().min(1).max(300),
  })
  .strict();
const tagged = <T extends readonly [string, ...string[]]>(ids: T) =>
  z
    .array(
      z
        .object({ id: z.enum(ids), evidence: z.array(evidence).min(1) })
        .strict(),
    )
    .max(30);
export const backfillEntry = z
  .object({
    sourceId: z.string(),
    sourceKey: z.string(),
    contentHash: hash,
    publisher: z
      .object({
        value: z.string().trim().min(1).max(200),
        evidence: z.array(evidence).min(1),
      })
      .strict()
      .nullable(),
    type: z
      .object({
        from: z.enum(LISTING_TYPE_IDS),
        to: z.enum(LISTING_TYPE_IDS),
        evidence: z.array(evidence).min(1),
      })
      .strict()
      .nullable(),
    difficulty: z
      .object({
        value: z.enum(["easy", "medium", "hard"]),
        evidence: z.array(evidence).min(1),
      })
      .strict()
      .nullable(),
    tags: tagged(TOPIC_IDS),
    roles: tagged(ROLE_IDS),
    languages: tagged(PROGRAMMING_LANGUAGE_IDS),
  })
  .strict();
export type BackfillEntry = z.infer<typeof backfillEntry>;
const review = z
  .object({
    status: z.enum(["pending", "approved"]),
    reviewedHash: hash.nullable(),
    reviewedAt: z.string().datetime().nullable(),
    reason: z.string().min(10).max(500),
  })
  .strict();
export const backfillFile = z
  .object({
    version: z.literal(1),
    run: z.literal(BACKFILL_RUN),
    rulesSha256: hash,
    overridesSha256: hash,
    reviewHash: hash,
    review,
    entries: z.array(backfillEntry).max(2500),
  })
  .strict();
export type BackfillFile = z.infer<typeof backfillFile>;

/** Sorted-key JSON so the same facts always hash the same. */
export function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  if (value && typeof value === "object")
    return `{${Object.entries(value)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([k, v]) => `${JSON.stringify(k)}:${stableJson(v)}`)
      .join(",")}}`;
  return JSON.stringify(value);
}
export function backfillReviewHash(
  file: Pick<BackfillFile, "rulesSha256" | "overridesSha256" | "entries">,
) {
  return sha256Hex(
    stableJson({
      run: BACKFILL_RUN,
      rulesSha256: file.rulesSha256,
      overridesSha256: file.overridesSha256,
      entries: file.entries,
    }),
  );
}
/** Exact reviewed hash or nothing: an unreviewed layer never applies. */
export function approvedBackfill(raw: unknown): BackfillFile | null {
  if (raw === null || raw === undefined) return null;
  const file = backfillFile.parse(raw);
  const computed = backfillReviewHash(file);
  if (computed !== file.reviewHash)
    throw new Error("catalog-backfill-hash-mismatch");
  if (file.review.status !== "approved") return null;
  if (file.review.reviewedHash !== computed)
    throw new Error("catalog-backfill-review-required");
  return file;
}
