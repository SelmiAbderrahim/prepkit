import "server-only";

import { eq, sql } from "drizzle-orm";

import { INGESTION_SOURCE_IDS } from "@/lib/prepkit/ingestion";
import { DERIVED_ROADMAP_ROLES } from "@/lib/prepkit/ingestion-parsers";
import { type ListingStatus, listingData } from "@/lib/prepkit/listings";
import type { DB } from "@/server/db/client";
import { listings } from "@/server/db/schema";

import { writeListing } from "./listings";
import { writeRoadmap } from "./roadmap-editor";

/**
 * Prompt 62 catalog corrections (P1-23, P1-30). A one-off, re-runnable
 * backfill for rows that the repository importer wrote with a value the
 * source never stated:
 *
 * - Difficulty. Before prompt 62 the importer inserted every repository
 *   listing as "medium" (no source states a level). Such a row becomes
 *   "unknown" when it is still exactly what the importer wrote: derived, from
 *   a repository source record (not a discovery acquisition), with no
 *   submitter, difficulty "medium", and only automated pipeline audit events.
 *   A row with any other audit event may carry an editor's level, so it is
 *   skipped and reported for a person to check.
 * - Roadmap role. Derived roadmaps take their role from
 *   `DERIVED_ROADMAP_ROLES`, the same map the parsers use.
 *
 * Every change goes through the owning audited write (`writeListing`,
 * `writeRoadmap`): the row is locked and version-checked, provenance,
 * attribution and licensed text are passed through unchanged, and an audit
 * event records the correction. Idempotency keys are bound to the row
 * version, and corrected rows no longer match, so a second run changes
 * nothing.
 */
export const CATALOG_CORRECTION_RUN = "prompt62-catalog-corrections-v1";
export const LEGACY_IMPORTER_DIFFICULTY = "medium";

/** Reasons written by the seed and catalog pipelines (prompts 19 to 60).
 * They approve a record or attach reviewed editorial and copy the stored
 * difficulty unchanged. */
export const PIPELINE_AUDIT_REASONS: readonly RegExp[] = [
  /^Reviewed repository-owned title, bounded metadata or prose, taxonomy, immutable source and license notice/,
  /^operator bulk approval \d{4}-\d{2}-\d{2}$/,
  /^Prompt 60 review \d{4}-\d{2}-\d{2}: /,
  /^Reviewed PrepKit editorial \(prompt 60\): /,
  // The form `scripts/prepkit-seed/editorial.ts` writes since a73a1ec0; it
  // attaches reviewed editorial only and copies every listing fact unchanged.
  /^Reviewed PrepKit editorial: /,
];

export const DIFFICULTY_CORRECTION_REASON =
  "Prompt 62 P1-23 catalog correction: the source states no level, so the importer default 'medium' becomes 'unknown'. Provenance, attribution and licensed text are unchanged.";

export function roadmapCorrectionReason(from: string, to: string) {
  return `Prompt 62 P1-30 catalog correction: role ${from} -> ${to}, from the source's subject (DERIVED_ROADMAP_ROLES). Provenance, attribution and steps are unchanged.`;
}

export function onlyPipelineEvents(reasons: readonly string[]) {
  return reasons.every((reason) =>
    PIPELINE_AUDIT_REASONS.some((pattern) => pattern.test(reason)),
  );
}

type ListingRow = {
  id: string;
  slug: string;
  sourceRepo: string;
  status: string;
  version: number;
  reasons: string[];
};
type RoadmapRow = {
  id: string;
  slug: string;
  sourceRepo: string;
  roleId: string;
  topicId: string | null;
  status: string;
  version: number;
};

export type CorrectionPlan = {
  difficulty: Array<{ id: string; slug: string; sourceRepo: string }>;
  /** Importer-default rows with a non-pipeline audit event. */
  difficultySkipped: Array<{ id: string; slug: string; sourceRepo: string }>;
  roadmaps: Array<{ id: string; slug: string; from: string; to: string }>;
  /** Retired roadmaps are reported, not edited. */
  roadmapsSkipped: Array<{
    id: string;
    slug: string;
    from: string;
    to: string;
  }>;
};

export async function planCatalogCorrections(db: DB): Promise<CorrectionPlan> {
  const candidates = await db.execute<ListingRow>(sql`
    select l.id, l.slug, l.source_repo as "sourceRepo", l.status, l.version,
      coalesce((select array_agg(e.reason order by e.created_at)
        from prepkit_listing_audit_events e where e.listing_id = l.id), '{}') as reasons
    from prepkit_listings l
    join prepkit_derived_records d
      on d.entity_type = 'listing' and d.entity_id = l.id and d.source_repo = l.source_repo
    where l.content_mode = 'derived'
      and l.difficulty = ${LEGACY_IMPORTER_DIFFICULTY}
      and l.submitted_by is null
      and l.source_repo in ${[...INGESTION_SOURCE_IDS]}
      and d.source_key not like 'discovery:%'
    order by l.source_repo, l.slug`);
  const plan: CorrectionPlan = {
    difficulty: [],
    difficultySkipped: [],
    roadmaps: [],
    roadmapsSkipped: [],
  };
  for (const row of candidates) {
    const item = { id: row.id, slug: row.slug, sourceRepo: row.sourceRepo };
    (onlyPipelineEvents(row.reasons)
      ? plan.difficulty
      : plan.difficultySkipped
    ).push(item);
  }
  const roadmaps = await db.execute<RoadmapRow>(sql`
    select id, slug, source_repo as "sourceRepo", role_id as "roleId",
      topic_id as "topicId", status, version
    from prepkit_roadmaps
    where origin = 'derived' and source_repo in ${Object.keys(DERIVED_ROADMAP_ROLES)}
    order by slug`);
  for (const row of roadmaps) {
    const to =
      DERIVED_ROADMAP_ROLES[
        row.sourceRepo as keyof typeof DERIVED_ROADMAP_ROLES
      ];
    if (row.roleId === to) continue;
    const item = { id: row.id, slug: row.slug, from: row.roleId, to };
    (row.status === "retired" ? plan.roadmapsSkipped : plan.roadmaps).push(
      item,
    );
  }
  return plan;
}

export type CorrectionResult = {
  plan: CorrectionPlan;
  applied: { difficulty: number; roadmaps: number };
  /** Rows that changed between planning and writing; rerun to retry. */
  conflicts: string[];
};

/** One audited P1-23 correction; false when the row no longer qualifies. */
export async function correctListingDifficulty(
  db: DB,
  actorId: string,
  id: string,
) {
  const [row] = await db.select().from(listings).where(eq(listings.id, id));
  if (!row || row.difficulty !== LEGACY_IMPORTER_DIFFICULTY) return false;
  const [joins] = await db.execute<{
    categories: string[];
    tags: string[];
    roles: string[];
    languages: string[];
  }>(sql`select
    array(select category_id from prepkit_listing_categories where listing_id = ${id}::uuid order by 1) as categories,
    array(select topic_id from prepkit_listing_tags where listing_id = ${id}::uuid order by 1) as tags,
    array(select role_id from prepkit_listing_roles where listing_id = ${id}::uuid order by 1) as roles,
    array(select language_id from prepkit_listing_languages where listing_id = ${id}::uuid order by 1) as languages`);
  if (!joins) return false;
  // Everything but the level is passed through exactly as stored, the same
  // projection the catalog import uses.
  const data = listingData.parse({
    slug: row.slug,
    title: row.title,
    description: row.description,
    url: row.url,
    type: row.type,
    difficulty: "unknown",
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
    ...joins,
  });
  await writeListing(db, {
    action: "update",
    actorId,
    id,
    version: row.version,
    status: row.status as ListingStatus,
    idempotencyKey: `${CATALOG_CORRECTION_RUN}:difficulty:${id}:${row.version}`,
    reason: DIFFICULTY_CORRECTION_REASON,
    data,
  });
  return true;
}

export async function applyCatalogCorrections(
  db: DB,
  options: { actorId: string; dryRun: boolean },
): Promise<CorrectionResult> {
  const plan = await planCatalogCorrections(db);
  const result: CorrectionResult = {
    plan,
    applied: { difficulty: 0, roadmaps: 0 },
    conflicts: [],
  };
  if (options.dryRun) return result;
  for (const item of plan.difficulty) {
    try {
      if (await correctListingDifficulty(db, options.actorId, item.id))
        result.applied.difficulty++;
    } catch (error) {
      if ((error as { code?: string }).code !== "CONFLICT") throw error;
      result.conflicts.push(`listing:${item.slug}`);
    }
  }
  for (const item of plan.roadmaps) {
    const [row] = await db.execute<RoadmapRow>(sql`
      select id, slug, role_id as "roleId", topic_id as "topicId", status, version
      from prepkit_roadmaps where id = ${item.id}::uuid`);
    if (!row || row.roleId !== item.from) continue;
    try {
      await writeRoadmap(db, {
        action: "update",
        actorId: options.actorId,
        id: row.id,
        version: row.version,
        idempotencyKey: `${CATALOG_CORRECTION_RUN}:role:${row.id}:${row.version}`,
        reason: roadmapCorrectionReason(item.from, item.to),
        data: {
          roleId: item.to,
          topicId: row.topicId,
          status: row.status as "pending" | "approved",
        },
      });
      result.applied.roadmaps++;
    } catch (error) {
      if ((error as { code?: string }).code !== "CONFLICT") throw error;
      result.conflicts.push(`roadmap:${item.slug}`);
    }
  }
  return result;
}
