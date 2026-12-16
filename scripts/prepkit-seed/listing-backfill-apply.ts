import { and, asc, eq } from "drizzle-orm";
import { sha256Hex } from "../../src/lib/prepkit/ingestion";
import {
  type ListingStatus,
  listingData,
} from "../../src/lib/prepkit/listings";
import type { DB } from "../../src/server/db/client";
import * as schema from "../../src/server/db/schema";
import {
  DIFFICULTY_CORRECTION_REASON,
  PIPELINE_AUDIT_REASONS,
  correctListingDifficulty,
  planCatalogCorrections,
} from "../../src/server/prepkit/catalog-corrections";
import { writeListing } from "../../src/server/prepkit/listings";
import type { CatalogReview } from "./catalog-review";
import {
  BACKFILL_REASON,
  BACKFILL_RUN,
  type BackfillEntry,
  type BackfillFile,
  stableJson,
} from "./listing-backfill";

type Link = NonNullable<CatalogReview["entries"][number]["link"]>;
function linkHealthy(url: string, link: Link | null) {
  return (
    !!link &&
    link.status === "healthy" &&
    !link.reviewRequired &&
    !!link.httpStatus &&
    link.httpStatus >= 200 &&
    link.httpStatus < 300 &&
    link.url === url
  );
}
const key = (entry: { sourceId: string; sourceKey: string }) =>
  `${entry.sourceId}:${entry.sourceKey}`;

/** Audit reasons the seed, catalog, acquisition and correction pipelines
 * write. A row with any other event may carry an editor's value, so the
 * backfill leaves that row alone and reports it. */
export function pipelineOwned(
  reasons: readonly string[],
  reviewReason: string,
) {
  return reasons.every(
    (reason) =>
      reason === reviewReason ||
      reason === BACKFILL_REASON ||
      reason === DIFFICULTY_CORRECTION_REASON ||
      /^OD-3X-01: /.test(reason) ||
      PIPELINE_AUDIT_REASONS.some((pattern) => pattern.test(reason)),
  );
}

type Row = typeof schema.listings.$inferSelect;
type Joins = {
  categories: string[];
  tags: string[];
  roles: string[];
  languages: string[];
};
export type BackfillTarget = {
  type: string;
  publisher: string | null;
  difficulty: string;
  tags: string[];
  roles: string[];
  languages: string[];
};

const union = (a: readonly string[], b: readonly { id: string }[]) =>
  [...new Set([...a, ...b.map((item) => item.id)])].sort();

/**
 * The reviewed values for one pipeline-owned row. Difficulty is the
 * evidenced level or `unknown`: no source states one otherwise, so an
 * importer default ("medium") never survives. Taxonomy is additive.
 */
export function backfillTarget(
  row: Pick<Row, "type" | "publisher" | "difficulty">,
  joins: Joins,
  entry: BackfillEntry | undefined,
): BackfillTarget {
  return {
    type:
      entry?.type &&
      (row.type === entry.type.from || row.type === entry.type.to)
        ? entry.type.to
        : row.type,
    publisher:
      entry?.publisher &&
      (row.publisher === null || row.publisher === entry.publisher.value)
        ? entry.publisher.value
        : row.publisher,
    difficulty: entry?.difficulty?.value ?? "unknown",
    tags: union(joins.tags, entry?.tags ?? []),
    roles: union(joins.roles, entry?.roles ?? []),
    languages: union(joins.languages, entry?.languages ?? []),
  };
}

async function joinsOf(tx: DB, id: string): Promise<Joins> {
  const ids = async <T extends Record<string, string>>(
    rows: Promise<T[]>,
    field: keyof T,
  ) => (await rows).map((row) => row[field] as string).sort();
  return {
    categories: await ids(
      tx
        .select({ id: schema.listingCategories.categoryId })
        .from(schema.listingCategories)
        .where(eq(schema.listingCategories.listingId, id)),
      "id",
    ),
    tags: await ids(
      tx
        .select({ id: schema.listingTags.topicId })
        .from(schema.listingTags)
        .where(eq(schema.listingTags.listingId, id)),
      "id",
    ),
    roles: await ids(
      tx
        .select({ id: schema.listingRoles.roleId })
        .from(schema.listingRoles)
        .where(eq(schema.listingRoles.listingId, id)),
      "id",
    ),
    languages: await ids(
      tx
        .select({ id: schema.listingLanguages.languageId })
        .from(schema.listingLanguages)
        .where(eq(schema.listingLanguages.listingId, id)),
      "id",
    ),
  };
}

export type BackfillResult = {
  /** Public listings retired by `quarantineFailedLinks`. */
  linkQuarantined: string[];
  applied: number;
  unchanged: number;
  notApproved: number;
  editorSkipped: string[];
  legacyDifficultyCorrected: number;
  fields: {
    publisher: number;
    type: number;
    difficulty: number;
    tags: number;
    roles: number;
    languages: number;
  };
};

/**
 * Runs inside the catalog-import transaction, after repository sync and
 * discovery staging and before the publication export, so `approved.json`
 * and the database receive the same values. Every write goes through the
 * audited `writeListing` with a version-bound idempotency key; a replay finds
 * nothing to change. A reviewed entry whose source record changed fails
 * closed (`catalog-backfill-stale`) and needs a new prepare and review.
 */
export async function applyListingBackfill(
  tx: DB,
  actorId: string,
  file: BackfillFile | null,
  manifest: CatalogReview,
): Promise<BackfillResult> {
  const quarantine = await quarantineFailedLinks(tx, actorId, manifest);
  const result: BackfillResult = {
    linkQuarantined: quarantine.slugs,
    applied: 0,
    unchanged: 0,
    notApproved: 0,
    editorSkipped: [],
    legacyDifficultyCorrected: quarantine.corrected,
    fields: {
      publisher: 0,
      type: 0,
      difficulty: 0,
      tags: 0,
      roles: 0,
      languages: 0,
    },
  };
  const approved = new Map(
    manifest.entries
      .filter((e) => e.kind === "listing" && e.review.status === "approved")
      .map((e) => [key(e), e]),
  );
  const entries = new Map<string, BackfillEntry>();
  for (const entry of file?.entries ?? []) {
    const reviewed = approved.get(key(entry));
    if (!reviewed) {
      result.notApproved++;
      continue;
    }
    if (reviewed.contentHash !== entry.contentHash)
      throw new Error("catalog-backfill-stale");
    entries.set(key(entry), entry);
  }
  const processed = new Set<string>();
  for (const reviewed of approved.values()) {
    const [derived] = await tx
      .select()
      .from(schema.derivedRecords)
      .where(
        and(
          eq(schema.derivedRecords.sourceRepo, reviewed.sourceId),
          eq(schema.derivedRecords.sourceKey, reviewed.sourceKey),
        ),
      );
    // The publication step reports a missing or changed derived record.
    if (
      !derived ||
      derived.state !== "active" ||
      derived.entityType !== "listing" ||
      derived.contentHash !== reviewed.contentHash
    )
      continue;
    const [row] = await tx
      .select()
      .from(schema.listings)
      .where(eq(schema.listings.id, derived.entityId))
      .for("update");
    if (!row) continue;
    processed.add(row.id);
    const entry = entries.get(key(reviewed));
    const reasons = (
      await tx
        .select({ reason: schema.listingAuditEvents.reason })
        .from(schema.listingAuditEvents)
        .where(eq(schema.listingAuditEvents.listingId, row.id))
        .orderBy(asc(schema.listingAuditEvents.createdAt))
    ).map((event) => event.reason);
    if (!pipelineOwned(reasons, reviewed.review.reason)) {
      if (entry || row.difficulty !== "unknown")
        result.editorSkipped.push(row.slug);
      continue;
    }
    const joins = await joinsOf(tx, row.id);
    const target = backfillTarget(row, joins, entry);
    const changed = {
      publisher: target.publisher !== row.publisher,
      type: target.type !== row.type,
      difficulty: target.difficulty !== row.difficulty,
      tags: stableJson(target.tags) !== stableJson(joins.tags),
      roles: stableJson(target.roles) !== stableJson(joins.roles),
      languages: stableJson(target.languages) !== stableJson(joins.languages),
    };
    if (!Object.values(changed).some(Boolean)) {
      result.unchanged++;
      continue;
    }
    for (const [field, value] of Object.entries(changed))
      if (value) result.fields[field as keyof typeof changed]++;
    const data = listingData.parse({
      slug: row.slug,
      title: row.title,
      description: row.description,
      publisher: target.publisher,
      url: row.url,
      type: target.type,
      difficulty: target.difficulty,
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
      categories: joins.categories,
      tags: target.tags,
      roles: target.roles,
      languages: target.languages,
    });
    await writeListing(tx, {
      action: "update",
      actorId,
      id: row.id,
      version: row.version,
      status: row.status as ListingStatus,
      idempotencyKey: `${BACKFILL_RUN}:${row.id}:${row.version}:${sha256Hex(stableJson(target))}`,
      reason: BACKFILL_REASON,
      data,
    });
    result.applied++;
  }
  // Rows outside the reviewed set (historical approvals, pending rows) keep
  // their values except the prompt 62 importer default, which the existing
  // audited correction turns into `unknown`.
  const plan = await planCatalogCorrections(tx);
  for (const item of plan.difficulty)
    if (await correctListingDifficulty(tx, actorId, item.id))
      result.legacyDifficultyCorrected++;
  result.editorSkipped.push(
    ...plan.difficultySkipped
      .filter((item) => !processed.has(item.id))
      .map((item) => item.slug),
  );
  result.editorSkipped.sort();
  return result;
}

/** Per-record evidence copied into the seed evidence `sourceFacts`. */
export function backfillEvidence(entry: BackfillEntry | undefined) {
  if (!entry) return undefined;
  const { sourceId: _s, sourceKey: _k, contentHash: _c, ...facts } = entry;
  return { run: BACKFILL_RUN, ...facts };
}

export const LINK_QUARANTINE_REASON =
  "Content-depth link recheck 2026-12-10: the exact URL no longer answered HEAD 2xx (redirects are not followed), so the listing is retired and its derived record quarantined until a reviewed sync restores it.";

/**
 * The pipeline's per-record quarantine for failed link evidence. A public
 * listing whose review-manifest entry is not approved and whose recorded
 * exact-URL HEAD check failed is retired through the audited service, and
 * its derived record is marked `quarantined`. The id, slug, favorites and
 * progress rows stay; a later reviewed sync reactivates it as `pending`.
 */
export async function quarantineFailedLinks(
  tx: DB,
  actorId: string,
  manifest: CatalogReview,
) {
  const quarantined: string[] = [];
  // The retire event is not a pipeline-only reason, so the prompt 62 level
  // correction would skip the row afterwards; correct it first when eligible.
  const legacyLevel = new Set(
    (await planCatalogCorrections(tx)).difficulty.map((item) => item.id),
  );
  let corrected = 0;
  for (const entry of manifest.entries) {
    if (
      entry.kind !== "listing" ||
      entry.review.status === "approved" ||
      !entry.link ||
      linkHealthy(entry.url, entry.link)
    )
      continue;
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
      derived.entityType !== "listing"
    )
      continue;
    const select = () =>
      tx
        .select({
          id: schema.listings.id,
          slug: schema.listings.slug,
          status: schema.listings.status,
          version: schema.listings.version,
        })
        .from(schema.listings)
        .where(eq(schema.listings.id, derived.entityId))
        .for("update");
    let [row] = await select();
    if (!row || row.status !== "approved") continue;
    if (
      legacyLevel.has(row.id) &&
      (await correctListingDifficulty(tx, actorId, row.id))
    ) {
      corrected++;
      [row] = await select();
      if (!row) continue;
    }
    await writeListing(tx, {
      action: "retire",
      actorId,
      id: row.id,
      version: row.version,
      idempotencyKey: `${BACKFILL_RUN}:link-quarantine:${row.id}:${row.version}`,
      reason: LINK_QUARANTINE_REASON,
    });
    await tx
      .update(schema.derivedRecords)
      .set({ state: "quarantined", updatedAt: new Date() })
      .where(eq(schema.derivedRecords.id, derived.id));
    quarantined.push(row.slug);
  }
  return { slugs: quarantined.sort(), corrected };
}
