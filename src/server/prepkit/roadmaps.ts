import "server-only";

import { createHash } from "node:crypto";
import {
  and,
  desc,
  eq,
  ilike,
  inArray,
  isNull,
  lt,
  notInArray,
  or,
  sql,
} from "drizzle-orm";

import {
  type RoadmapHit,
  roadmapSearchPlan,
} from "@/lib/prepkit/directory-search";
import {
  PERMANENT_LINK_ONLY_SOURCE_IDS,
  isPermanentlyLinkOnly,
} from "@/lib/prepkit/ingestion";
import type { RoadmapOutcomeLocales } from "@/lib/prepkit/roadmap-editor";
import {
  type FavoriteTargetType,
  type GuestState,
  ROADMAP_INDEX_LIMIT,
} from "@/lib/prepkit/roadmaps";
import { cached } from "@/lib/redis-cache";
import type { DB } from "@/server/db/client";
import {
  companies,
  favorites,
  listings,
  memberRetentionAuditEvents,
  memberRoadmapListings,
  questions,
  roadmapNodes,
  roadmapProgress,
  roadmaps,
} from "@/server/db/schema";

/**
 * Prompt 64 P0-3: a trackable step is a node with a parent and no children.
 * The root is the roadmap's introduction and a node with children is a
 * section heading; neither has a checkbox, so neither counts toward the free
 * 25-step limit or a progress total. Older progress that still lists such a
 * node keeps the id in storage and is ignored.
 */
export function stepNodeSql(alias: string) {
  return sql.raw(
    `(${alias}.parent_id is not null and not exists (select 1 from prepkit_roadmap_nodes step_child where step_child.parent_id = ${alias}.id))`,
  );
}

export class RoadmapError extends Error {
  constructor(readonly code: "BAD_REQUEST" | "NOT_FOUND" | "CONFLICT") {
    super(code);
  }
}

type GuestMergeResult = {
  favoritesAccepted: number;
  progressNodesAdded: number;
};

export type PublicResource = {
  id: string;
  resourceType: "listing" | "question" | "external_link";
  position: number;
  slug: string | null;
  title: string;
  url: string | null;
  attribution: unknown;
  license: string | null;
  /**
   * Prompt 64 P1-3: what a step's collapsed "Details" shows for a listing.
   * The source description is withheld by the renderer for link-only
   * sources; reviewed summaries are current only (matching content hash).
   */
  description?: string | null;
  editorialSummaries?: Record<string, string> | null;
  sourceRepo?: string | null;
  /**
   * Prompt 66: the listing's price model, for the roadmap hero's "free,
   * openly licensed sources" chip. Null for questions and external links.
   */
  priceModel?: string | null;
  /** Set by a page that curated this listing ("why listed"). */
  reason?: string;
};

export type PublicRoadmapNode = {
  id: string;
  title: string;
  position: number;
  directAnswer: string;
  /** PrepKit advice; null until reviewed. */
  learningOutcome: string | null;
  /** Reviewed translations of `learningOutcome`; null until reviewed. */
  learningOutcomeLocales: RoadmapOutcomeLocales | null;
  effortHours: number | null;
  /**
   * Prompt 68: part of the roadmap's editorial starter track (steps of
   * PrepKit-written roadmaps only). Absent in older cached reads.
   */
  starter?: boolean;
  resources: PublicResource[];
  /**
   * Prompt 64 P1-2: approved PrepKit practice questions for this step
   * ("Check yourself"), in reviewed order. Absent in older cached reads.
   */
  practice?: RoadmapPracticeQuestion[];
  children: PublicRoadmapNode[];
};

export type RoadmapPracticeQuestion = {
  slug: string;
  difficulty: string;
  /** Title per locale, from the reviewed question copies. */
  titles: Record<string, string>;
};

export async function roadmapBySlug(db: DB, slug: string) {
  const [roadmap] = await db
    .select()
    .from(roadmaps)
    .where(and(eq(roadmaps.slug, slug), eq(roadmaps.status, "approved")))
    .limit(1);
  if (!roadmap) throw new RoadmapError("NOT_FOUND");
  const rows = await db.execute<{
    id: string;
    parentId: string | null;
    title: string;
    position: number;
    directAnswer: string;
    learningOutcome: string | null;
    learningOutcomeLocales: RoadmapOutcomeLocales | null;
    effortHours: number | null;
    starter: boolean;
  }>(sql`
    select id, parent_id as "parentId", title, position,
           direct_answer as "directAnswer",
           learning_outcome as "learningOutcome",
           learning_outcome_locales as "learningOutcomeLocales",
           effort_hours as "effortHours",
           starter
    from prepkit_roadmap_nodes
    where roadmap_id = ${roadmap.id}
    order by position, title, id
  `);
  const resources = await db.execute<PublicResource & { nodeId: string }>(sql`
    select r.id, r.node_id as "nodeId", r.resource_type as "resourceType",
           r.position, coalesce(l.slug, q.slug) as slug,
           coalesce(l.title, q.title, r.external_title) as title,
           coalesce(l.url, q.external_url, r.external_url) as url,
           case when r.resource_type = 'listing' then l.attribution
                when r.resource_type = 'question' then q.attribution
                else r.attribution end as attribution,
           coalesce(l.license, q.license) as license,
           l.description,
           l.price_model as "priceModel",
           l.source_repo as "sourceRepo",
           case when l.editorial is not null
                 and l.editorial->>'sourceContentHash' = l.attribution->>'contentHash'
                then (select jsonb_object_agg(k, v->'summary')
                        from jsonb_each(l.editorial->'locales') as x(k, v))
           end as "editorialSummaries"
    from prepkit_roadmap_node_resources r
    join prepkit_roadmap_nodes n on n.id = r.node_id
    left join prepkit_listings l on l.id = r.listing_id and l.status = 'approved'
    left join prepkit_questions q on q.id = r.question_id and q.status = 'approved'
    where n.roadmap_id = ${roadmap.id}
      and (r.resource_type = 'external_link' or l.id is not null or q.id is not null)
    order by r.position, r.id
  `);
  const resourceMap = new Map<string, PublicResource[]>();
  for (const resource of resources) {
    const { nodeId, ...value } = resource;
    resourceMap.set(nodeId, [...(resourceMap.get(nodeId) ?? []), value]);
  }
  const practice = await db.execute<
    RoadmapPracticeQuestion & { nodeId: string }
  >(sql`
    select p.node_id as "nodeId", o.slug, o.difficulty,
           (select coalesce(jsonb_object_agg(c.key, c.value->>'title'), '{}'::jsonb)
              from jsonb_each(o.copies) c) as titles
    from prepkit_roadmap_node_practice p
    join prepkit_roadmap_nodes n on n.id = p.node_id
    join prepkit_original_questions o
      on o.id = p.question_id and o.status = 'approved'
    where n.roadmap_id = ${roadmap.id}
    order by p.node_id, p.position
  `);
  const practiceMap = new Map<string, RoadmapPracticeQuestion[]>();
  for (const { nodeId, ...question } of practice)
    practiceMap.set(nodeId, [...(practiceMap.get(nodeId) ?? []), question]);
  const nodeMap = new Map<string, PublicRoadmapNode>();
  for (const row of rows) {
    nodeMap.set(row.id, {
      id: row.id,
      title: row.title,
      position: row.position,
      directAnswer: row.directAnswer,
      learningOutcome: row.learningOutcome,
      learningOutcomeLocales: row.learningOutcomeLocales,
      effortHours: row.effortHours,
      // Only a PrepKit-written roadmap shows a starter track (prompt 68).
      starter: roadmap.origin === "original" && row.starter === true,
      resources: resourceMap.get(row.id) ?? [],
      ...(practiceMap.has(row.id) ? { practice: practiceMap.get(row.id) } : {}),
      children: [],
    });
  }
  let root: PublicRoadmapNode | undefined;
  for (const row of rows) {
    const node = nodeMap.get(row.id) as PublicRoadmapNode;
    if (row.parentId) nodeMap.get(row.parentId)?.children.push(node);
    else root = node;
  }
  if (!root) throw new RoadmapError("NOT_FOUND");
  return { ...roadmap, root };
}

/**
 * Prompt 64 P1-2: every approved roadmap step that lists this original
 * practice question under "Check yourself", for the question page's back
 * links. Titles are the roadmaps' English source text.
 */
export async function practiceQuestionSteps(db: DB, questionId: string) {
  return db.execute<{
    roadmapSlug: string;
    roadmapTitle: string;
    nodeId: string;
    stepTitle: string;
  }>(sql`
    select r.slug as "roadmapSlug", r.title as "roadmapTitle",
           n.id as "nodeId", n.title as "stepTitle"
    from prepkit_roadmap_node_practice p
    join prepkit_roadmap_nodes n on n.id = p.node_id
    join prepkit_roadmaps r on r.id = n.roadmap_id and r.status = 'approved'
    where p.question_id = ${questionId}
    order by r.title, r.slug, n.position, n.id
    limit 50
  `);
}

/** Public card projection shared by the index and roadmap search. */
const roadmapCard = {
  id: roadmaps.id,
  slug: roadmaps.slug,
  title: roadmaps.title,
  description: roadmaps.description,
  roleId: roadmaps.roleId,
  topicId: roadmaps.topicId,
  origin: roadmaps.origin,
  attribution: roadmaps.attribution,
  license: roadmaps.license,
  sourceRepo: roadmaps.sourceRepo,
  sourceCommit: roadmaps.sourceCommit,
  lastSynced: roadmaps.lastSynced,
  updatedAt: roadmaps.updatedAt,
  // Keep the outer qualifier: Drizzle strips Column qualifiers in scalar selections.
  nodeCount: sql<number>`(select count(*)::int from prepkit_roadmap_nodes n where n.roadmap_id = "prepkit_roadmaps"."id")`,
  /** Trackable steps (prompt 64 P0-3); `nodeCount` still feeds page guards. */
  stepCount: sql<number>`(select count(*)::int from prepkit_roadmap_nodes n where n.roadmap_id = "prepkit_roadmaps"."id" and ${stepNodeSql("n")})`,
  /** Prompt 68: starter steps; zero for derived roadmaps. */
  starterStepCount: sql<number>`(select count(*)::int from prepkit_roadmap_nodes n where n.roadmap_id = "prepkit_roadmaps"."id" and "prepkit_roadmaps"."origin" = 'original' and n.starter and ${stepNodeSql("n")})`,
  /**
   * Prompt 68: summed step `effortHours`, or null when any step lacks one
   * (the same rule as the roadmap hero: never estimate a missing number).
   */
  stepEffortHours: sql<
    number | null
  >`(select case when count(*) = 0 or count(*) filter (where n.effort_hours is null) > 0 then null else sum(n.effort_hours)::int end from prepkit_roadmap_nodes n where n.roadmap_id = "prepkit_roadmaps"."id" and ${stepNodeSql("n")})`,
  /** Prompt 68: the same sum over the starter steps; null without any. */
  starterEffortHours: sql<
    number | null
  >`(select case when count(*) = 0 or count(*) filter (where n.effort_hours is null) > 0 then null else sum(n.effort_hours)::int end from prepkit_roadmap_nodes n where n.roadmap_id = "prepkit_roadmaps"."id" and "prepkit_roadmaps"."origin" = 'original' and n.starter and ${stepNodeSql("n")})`,
};

export async function roadmapIndex(
  db: DB,
  input: { roleId?: string; topicId?: string; limit?: number },
) {
  return db
    .select({
      ...roadmapCard,
      // Resources a visitor can open, matching `roadmapBySlug`.
      resourceCount: sql<number>`(select count(*)::int from prepkit_roadmap_node_resources r join prepkit_roadmap_nodes n on n.id = r.node_id left join prepkit_listings l on l.id = r.listing_id and l.status = 'approved' left join prepkit_questions q on q.id = r.question_id and q.status = 'approved' where n.roadmap_id = "prepkit_roadmaps"."id" and (r.resource_type = 'external_link' or l.id is not null or q.id is not null))`,
    })
    .from(roadmaps)
    .where(
      and(
        eq(roadmaps.status, "approved"),
        input.roleId ? eq(roadmaps.roleId, input.roleId) : undefined,
        input.topicId ? eq(roadmaps.topicId, input.topicId) : undefined,
      ),
    )
    .orderBy(roadmaps.title, roadmaps.id)
    .limit(Math.min(input.limit ?? 50, ROADMAP_INDEX_LIMIT));
}

export type RoadmapSearchResult = {
  items: (RoadmapHit & { updatedAt: string })[];
  total: number;
};

/**
 * Prompt 61 P1.6: approved roadmaps as a directory entity kind. Every term
 * left after dropping the kind words ("roadmap") must occur in the title,
 * description, role or topic; an empty query lists every approved roadmap.
 * The approved set is small (the index caps at 100), so a bounded ILIKE scan
 * is enough. The Redis key carries a roadmap revision read in the same
 * snapshot, so a publication change is never served from an older key.
 */
export async function searchRoadmaps(
  db: DB,
  input: { query: string; roleId?: string; topicId?: string; limit?: number },
): Promise<RoadmapSearchResult> {
  const { terms, subjectTopics, subjectTerms } = roadmapSearchPlan(input.query);
  const termMatches = (term: string) => {
    const pattern = `%${term.replace(/[\\%_]/g, "\\$&")}%`;
    return or(
      ilike(roadmaps.title, pattern),
      ilike(roadmaps.description, pattern),
      ilike(roadmaps.roleId, pattern),
      ilike(roadmaps.topicId, pattern),
    );
  };
  const limit = Math.min(
    Math.max(input.limit ?? ROADMAP_INDEX_LIMIT, 1),
    ROADMAP_INDEX_LIMIT,
  );
  return db.transaction(
    async (tx) => {
      const [revision] = await tx.execute<{ value: string }>(sql`
        select md5(coalesce(string_agg(id::text || status || version::text || updated_at::text, ',' order by id), '')) as value
        from prepkit_roadmaps`);
      return cached(
        {
          revision: revision?.value ?? "",
          terms,
          subjectTopics,
          subjectTerms,
          roleId: input.roleId ?? null,
          topicId: input.topicId ?? null,
          limit,
        },
        async () => {
          const rows = await tx
            .select({
              ...roadmapCard,
              total: sql<number>`count(*) over ()`.mapWith(Number),
            })
            .from(roadmaps)
            .where(
              and(
                eq(roadmaps.status, "approved"),
                // Same rule as the index and the roadmap page: a restored
                // row from a permanently link-only source has no public URL.
                or(
                  isNull(roadmaps.sourceRepo),
                  notInArray(roadmaps.sourceRepo, [
                    ...PERMANENT_LINK_ONLY_SOURCE_IDS,
                  ]),
                ),
                input.roleId ? eq(roadmaps.roleId, input.roleId) : undefined,
                input.topicId ? eq(roadmaps.topicId, input.topicId) : undefined,
                subjectTopics.length
                  ? or(
                      and(...terms.map(termMatches)),
                      and(
                        inArray(roadmaps.topicId, subjectTopics),
                        ...subjectTerms.map(termMatches),
                      ),
                    )
                  : and(...terms.map(termMatches)),
              ),
            )
            .orderBy(roadmaps.title, roadmaps.id)
            .limit(limit);
          return {
            items: rows.map(({ total: _total, ...row }) => ({
              ...row,
              origin: row.origin === "derived" ? "derived" : "original",
              lastSynced: row.lastSynced?.toISOString() ?? null,
              updatedAt: row.updatedAt.toISOString(),
            })),
            total: rows[0]?.total ?? 0,
          } satisfies RoadmapSearchResult;
        },
        { namespace: "prepkit:roadmaps:search:v2", ttlSeconds: 60 },
      );
    },
    { isolationLevel: "repeatable read", accessMode: "read only" },
  );
}

async function assertFavoriteTarget(
  db: DB,
  targetType: FavoriteTargetType,
  targetId: string,
) {
  const table = {
    listing: listings,
    company: companies,
    question: questions,
    roadmap: roadmaps,
  }[targetType];
  const [target] = await db
    .select({ id: table.id })
    .from(table)
    .where(and(eq(table.id, targetId), eq(table.status, "approved")))
    .limit(1);
  if (!target) throw new RoadmapError("NOT_FOUND");
}

/** "Toggle" uses an explicit desired state, so retries cannot invert twice. */
export async function setFavorite(
  db: DB,
  userId: string,
  input: {
    targetType: FavoriteTargetType;
    targetId: string;
    favorite: boolean;
  },
) {
  if (input.favorite) {
    // Only a listed target can be saved. Removing a saved row needs no such
    // check: a member must be able to drop an item that was since retired.
    await assertFavoriteTarget(db, input.targetType, input.targetId);
    await db
      .insert(favorites)
      .values({
        userId,
        targetType: input.targetType,
        targetId: input.targetId,
      })
      .onConflictDoNothing();
  } else {
    await db
      .delete(favorites)
      .where(
        and(
          eq(favorites.userId, userId),
          eq(favorites.targetType, input.targetType),
          eq(favorites.targetId, input.targetId),
        ),
      );
  }
  return { favorite: input.favorite };
}

/** Prompt 61 P3.12: bound on a member's own additions to one roadmap. */
export const MEMBER_ROADMAP_LISTING_LIMIT = 100;

/**
 * Add or remove one approved listing among the member's own resources on an
 * approved roadmap. The desired state is explicit, so retries are idempotent;
 * the curated tree and node progress never change, and additions do not
 * count toward the free tracked-step limit. Removing always works, even for
 * a listing or roadmap retired since.
 */
export async function setMemberRoadmapListing(
  db: DB,
  userId: string,
  input: { roadmapId: string; listingId: string; added: boolean },
) {
  return db.transaction(async (tx) => {
    // Same per-member lock as progress writes: one member, one writer.
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtext(${`roadmap-progress:${userId}`}))`,
    );
    const where = and(
      eq(memberRoadmapListings.userId, userId),
      eq(memberRoadmapListings.roadmapId, input.roadmapId),
      eq(memberRoadmapListings.listingId, input.listingId),
    );
    if (!input.added) {
      await tx.delete(memberRoadmapListings).where(where);
      return { added: false };
    }
    const [roadmap] = await tx
      .select({ id: roadmaps.id, sourceRepo: roadmaps.sourceRepo })
      .from(roadmaps)
      .where(
        and(eq(roadmaps.id, input.roadmapId), eq(roadmaps.status, "approved")),
      )
      .limit(1);
    if (!roadmap || isPermanentlyLinkOnly({ sourceId: roadmap.sourceRepo }))
      throw new RoadmapError("NOT_FOUND");
    const [listing] = await tx
      .select({ id: listings.id })
      .from(listings)
      .where(
        and(eq(listings.id, input.listingId), eq(listings.status, "approved")),
      )
      .limit(1);
    if (!listing) throw new RoadmapError("NOT_FOUND");
    const [existing] = await tx
      .select({ count: sql<number>`count(*)::int` })
      .from(memberRoadmapListings)
      .where(
        and(
          eq(memberRoadmapListings.userId, userId),
          eq(memberRoadmapListings.roadmapId, input.roadmapId),
        ),
      );
    const [already] = await tx
      .select({ listingId: memberRoadmapListings.listingId })
      .from(memberRoadmapListings)
      .where(where)
      .limit(1);
    if (!already && (existing?.count ?? 0) >= MEMBER_ROADMAP_LISTING_LIMIT)
      throw new RoadmapError("CONFLICT");
    await tx
      .insert(memberRoadmapListings)
      .values({ userId, ...input })
      .onConflictDoNothing();
    return { added: true };
  });
}

/** The member's own additions, scoped to the session member. */
export async function listMemberRoadmapListings(
  db: DB,
  userId: string,
  input: { roadmapId?: string; listingId?: string },
) {
  const rows = await db
    .select({
      roadmapId: memberRoadmapListings.roadmapId,
      listingId: memberRoadmapListings.listingId,
      createdAt: memberRoadmapListings.createdAt,
      roadmapTitle: roadmaps.title,
      roadmapSlug: roadmaps.slug,
      listingTitle: listings.title,
      listingSlug: listings.slug,
      listingStatus: listings.status,
    })
    .from(memberRoadmapListings)
    .innerJoin(roadmaps, eq(roadmaps.id, memberRoadmapListings.roadmapId))
    .innerJoin(listings, eq(listings.id, memberRoadmapListings.listingId))
    .where(
      and(
        eq(memberRoadmapListings.userId, userId),
        input.roadmapId
          ? eq(memberRoadmapListings.roadmapId, input.roadmapId)
          : undefined,
        input.listingId
          ? eq(memberRoadmapListings.listingId, input.listingId)
          : undefined,
      ),
    )
    .orderBy(desc(memberRoadmapListings.createdAt))
    .limit(MEMBER_ROADMAP_LISTING_LIMIT * 5);
  return {
    items: rows.map((row) => ({
      ...row,
      createdAt: row.createdAt.toISOString(),
      // A retired listing stays visible to its owner, without its title link.
      available: row.listingStatus === "approved",
    })),
  };
}

type FavoriteCursor = { createdAt: string; targetId: string };

export async function listFavorites(
  db: DB,
  userId: string,
  input: {
    targetType: FavoriteTargetType;
    limit: number;
    cursor?: FavoriteCursor;
  },
) {
  const cursorDate = input.cursor && new Date(input.cursor.createdAt);
  if (cursorDate && Number.isNaN(cursorDate.getTime()))
    throw new RoadmapError("BAD_REQUEST");
  const rows = await db
    .select()
    .from(favorites)
    .where(
      and(
        eq(favorites.userId, userId),
        eq(favorites.targetType, input.targetType),
        cursorDate
          ? or(
              lt(favorites.createdAt, cursorDate),
              and(
                eq(favorites.createdAt, cursorDate),
                lt(
                  favorites.targetId,
                  (input.cursor as FavoriteCursor).targetId,
                ),
              ),
            )
          : undefined,
      ),
    )
    .orderBy(desc(favorites.createdAt), desc(favorites.targetId))
    .limit(input.limit + 1);
  const hasMore = rows.length > input.limit;
  const items = rows.slice(0, input.limit);
  const last = items.at(-1);
  return {
    items,
    nextCursor:
      hasMore && last
        ? { createdAt: last.createdAt.toISOString(), targetId: last.targetId }
        : null,
  };
}

/**
 * Completed steps that still exist, per progress row. Owner decision D3
 * (prompt 61, 2026-10-02): only steps of approved roadmaps use free slots.
 * Rows of retired or unpublished roadmaps stay stored and readable but do
 * not count, and an id whose node was deleted from its tree counts nowhere.
 */
async function liveCompletedNodes(db: DB, userId: string) {
  return db.execute<{
    roadmapId: string;
    nodeId: string;
    approved: boolean;
    step: boolean;
  }>(
    sql`
    select p.roadmap_id as "roadmapId", n.id as "nodeId",
           r.status = 'approved' as approved, ${stepNodeSql("n")} as step
    from prepkit_roadmap_progress p
    cross join unnest(p.completed_node_ids) as c(node_id)
    join prepkit_roadmap_nodes n
      on n.id = c.node_id and n.roadmap_id = p.roadmap_id
    join prepkit_roadmaps r on r.id = p.roadmap_id
    where p.user_id = ${userId}
  `,
  );
}

export async function setNodeComplete(
  db: DB,
  userId: string,
  input: {
    roadmapId: string;
    nodeId: string;
    completed: boolean;
    expectedVersion: number;
    requestId: string;
  },
) {
  return db.transaction(async (tx) => {
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtext(${`roadmap-progress:${userId}`}))`,
    );
    const [node] = await tx
      .select({
        id: roadmapNodes.id,
        step: sql<boolean>`${stepNodeSql("prepkit_roadmap_nodes")}`,
      })
      .from(roadmapNodes)
      .innerJoin(roadmaps, eq(roadmaps.id, roadmapNodes.roadmapId))
      .where(
        and(
          eq(roadmapNodes.id, input.nodeId),
          eq(roadmapNodes.roadmapId, input.roadmapId),
          eq(roadmaps.status, "approved"),
        ),
      );
    if (!node) throw new RoadmapError("NOT_FOUND");
    // Only a step can be ticked; clearing an older non-step id still works.
    if (input.completed && !node.step) throw new RoadmapError("NOT_FOUND");
    const [current] = await tx
      .select()
      .from(roadmapProgress)
      .where(
        and(
          eq(roadmapProgress.userId, userId),
          eq(roadmapProgress.roadmapId, input.roadmapId),
        ),
      )
      .for("update");
    const version = current?.version ?? 0;
    if (version !== input.expectedVersion) throw new RoadmapError("CONFLICT");
    // A tree rebuild outside the editor can delete nodes without touching
    // progress; such ids are dropped when this row is next written, so the
    // node guard trigger accepts the update.
    const live = current?.completedNodeIds.length
      ? await tx
          .select({ id: roadmapNodes.id })
          .from(roadmapNodes)
          .where(
            and(
              eq(roadmapNodes.roadmapId, input.roadmapId),
              inArray(roadmapNodes.id, current.completedNodeIds),
            ),
          )
      : [];
    const values = new Set(live.map((row) => row.id));
    const changed = input.completed
      ? !values.has(input.nodeId)
      : values.has(input.nodeId);
    if (input.completed) values.add(input.nodeId);
    else values.delete(input.nodeId);
    if (!changed) return current ?? null;
    const completedNodeIds = [...values].sort();
    const [progress] = current
      ? await tx
          .update(roadmapProgress)
          .set({
            completedNodeIds,
            version: version + 1,
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(roadmapProgress.userId, userId),
              eq(roadmapProgress.roadmapId, input.roadmapId),
              eq(roadmapProgress.version, version),
            ),
          )
          .returning()
      : await tx
          .insert(roadmapProgress)
          .values({
            userId,
            roadmapId: input.roadmapId,
            completedNodeIds,
          })
          .returning();
    if (!progress) throw new RoadmapError("CONFLICT");
    return progress;
  });
}

export async function readProgress(db: DB, userId: string, roadmapId?: string) {
  return db
    .select()
    .from(roadmapProgress)
    .where(
      and(
        eq(roadmapProgress.userId, userId),
        roadmapId ? eq(roadmapProgress.roadmapId, roadmapId) : undefined,
      ),
    )
    .orderBy(desc(roadmapProgress.updatedAt), roadmapProgress.roadmapId);
}

export async function mergeGuestState(
  db: DB,
  userId: string,
  state: GuestState,
  requestId: string,
) {
  const requestHash = createHash("sha256")
    .update(JSON.stringify(state))
    .digest("hex");
  const result = await db.transaction(async (tx) => {
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtext(${`guest-merge:${userId}`}))`,
    );
    // Same per-member lock as setNodeComplete, so a merge and a single step
    // write cannot overwrite each other.
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtext(${`roadmap-progress:${userId}`}))`,
    );
    const [prior] = await tx
      .select()
      .from(memberRetentionAuditEvents)
      .where(
        and(
          eq(memberRetentionAuditEvents.userId, userId),
          eq(memberRetentionAuditEvents.eventType, "guest_merge"),
          eq(memberRetentionAuditEvents.requestId, requestId),
        ),
      );
    if (prior) {
      if (prior.payload.requestHash !== requestHash)
        throw new RoadmapError("CONFLICT");
      return {
        ...(prior.payload.result as GuestMergeResult),
        limit: null as null,
      };
    }
    const uniqueFavorites = [
      ...new Map(
        state.favorites.map((item) => [
          `${item.targetType}:${item.targetId}`,
          item,
        ]),
      ).values(),
    ];
    for (const favorite of uniqueFavorites)
      await assertFavoriteTarget(
        tx as unknown as DB,
        favorite.targetType,
        favorite.targetId,
      );

    const requested = new Map<string, Set<string>>();
    for (const item of state.progress) {
      const set = requested.get(item.roadmapId) ?? new Set<string>();
      for (const nodeId of item.completedNodeIds) set.add(nodeId);
      requested.set(item.roadmapId, set);
    }
    for (const [roadmapId, nodeIds] of requested) {
      if (nodeIds.size === 0) continue;
      const valid = await tx
        .select({
          id: roadmapNodes.id,
          step: sql<boolean>`${stepNodeSql("prepkit_roadmap_nodes")}`,
        })
        .from(roadmapNodes)
        .innerJoin(roadmaps, eq(roadmaps.id, roadmapNodes.roadmapId))
        .where(
          and(
            eq(roadmapNodes.roadmapId, roadmapId),
            eq(roadmaps.status, "approved"),
            inArray(roadmapNodes.id, [...nodeIds]),
          ),
        );
      if (valid.length !== nodeIds.size) throw new RoadmapError("NOT_FOUND");
      // Prompt 64 P0-3: a guest who ticked an introduction or section node
      // before steps were defined keeps only real steps on merge.
      for (const row of valid) if (!row.step) nodeIds.delete(row.id);
    }
    const existingRows = await tx
      .select()
      .from(roadmapProgress)
      .where(eq(roadmapProgress.userId, userId))
      .for("update");
    const liveByRoadmap = new Map<string, Set<string>>();
    for (const row of await liveCompletedNodes(tx as unknown as DB, userId)) {
      const set = liveByRoadmap.get(row.roadmapId) ?? new Set<string>();
      set.add(row.nodeId);
      liveByRoadmap.set(row.roadmapId, set);
    }
    for (const favorite of uniqueFavorites) {
      await tx
        .insert(favorites)
        .values({ userId, ...favorite })
        .onConflictDoNothing();
    }
    let mergedProgress = 0;
    for (const [roadmapId, nodeIds] of requested) {
      const current = existingRows.find((row) => row.roadmapId === roadmapId);
      // Ids of deleted nodes are dropped when the row is rewritten.
      const union = new Set(liveByRoadmap.get(roadmapId) ?? []);
      const before = union.size;
      for (const nodeId of nodeIds) union.add(nodeId);
      if (union.size === before) continue;
      mergedProgress += union.size - before;
      const completedNodeIds = [...union].sort();
      if (current) {
        await tx
          .update(roadmapProgress)
          .set({
            completedNodeIds,
            version: current.version + 1,
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(roadmapProgress.userId, userId),
              eq(roadmapProgress.roadmapId, roadmapId),
            ),
          );
      } else {
        await tx.insert(roadmapProgress).values({
          userId,
          roadmapId,
          completedNodeIds,
        });
      }
    }
    const mergeResult = {
      favoritesAccepted: uniqueFavorites.length,
      progressNodesAdded: mergedProgress,
    };
    await tx.insert(memberRetentionAuditEvents).values({
      userId,
      eventType: "guest_merge",
      requestId,
      payload: { requestHash, result: mergeResult },
    });
    return mergeResult;
  });
  return result;
}
