import "server-only";

import { createHash, randomUUID } from "node:crypto";
import { and, eq, inArray, sql } from "drizzle-orm";

import {
  type DerivedRoadmapEditorData,
  type RoadmapEditorData,
  type RoadmapEditorNode,
  derivedRoadmapEditorData,
  roadmapEditorData,
} from "@/lib/prepkit/roadmap-editor";
import type { DB } from "@/server/db/client";
import {
  editorialAuditEvents,
  listings,
  memberRoles,
  questions,
  roadmapNodeResources,
  roadmapNodes,
  roadmaps,
  roles,
  topics,
} from "@/server/db/schema";
import { EditorialError } from "@/server/prepkit/company-questions";

type Transaction = Parameters<Parameters<DB["transaction"]>[0]>[0];

export type RoadmapWrite = {
  action: "create" | "update" | "retire";
  actorId: string;
  idempotencyKey: string;
  reason: string;
  id?: string;
  version?: number;
  data?: RoadmapEditorData | DerivedRoadmapEditorData;
};

async function assertExists(
  tx: Transaction,
  table: typeof roles | typeof topics,
  id: string,
) {
  const [row] = await tx
    .select({ id: table.id })
    .from(table)
    .where(eq(table.id, id))
    .limit(1);
  if (!row) throw new EditorialError("BAD_REQUEST");
}

async function assertTaxonomy(
  tx: Transaction,
  data: { roleId: string; topicId: string | null },
) {
  await assertExists(tx, roles, data.roleId);
  if (data.topicId) await assertExists(tx, topics, data.topicId);
}

async function assertResources(tx: Transaction, nodes: RoadmapEditorNode[]) {
  const resources = nodes.flatMap((node) => node.resources);
  const listingIds = resources.flatMap((r) =>
    r.resourceType === "listing" ? [r.listingId] : [],
  );
  const questionIds = resources.flatMap((r) =>
    r.resourceType === "question" ? [r.questionId] : [],
  );
  for (const [table, ids] of [
    [listings, listingIds],
    [questions, questionIds],
  ] as const) {
    const unique = [...new Set(ids)];
    if (!unique.length) continue;
    const found = await tx
      .select({ id: table.id })
      .from(table)
      .where(inArray(table.id, unique));
    if (found.length !== unique.length) throw new EditorialError("BAD_REQUEST");
  }
}

/**
 * Replace the tree in one transaction. Nodes are deleted and re-inserted
 * parent-first with their existing ids, so member progress on kept nodes
 * survives; the immediate single-root and sibling-position indexes never see
 * a transient duplicate, and the deferred tree guard checks the result at
 * commit. Deleted node ids are stripped from member progress.
 */
async function syncTree(
  tx: Transaction,
  roadmapId: string,
  nodes: RoadmapEditorNode[],
) {
  const existing = await tx
    .select({
      id: roadmapNodes.id,
      learningOutcome: roadmapNodes.learningOutcome,
      learningOutcomeLocales: roadmapNodes.learningOutcomeLocales,
      effortHours: roadmapNodes.effortHours,
    })
    .from(roadmapNodes)
    .where(eq(roadmapNodes.roadmapId, roadmapId))
    .for("update");
  const existingIds = new Set(existing.map((row) => row.id));
  const stored = new Map(existing.map((row) => [row.id, row]));
  for (const node of nodes) {
    if (node.id && !existingIds.has(node.id))
      throw new EditorialError("BAD_REQUEST");
  }
  const idByKey = new Map(
    nodes.map((node) => [node.key, node.id ?? randomUUID()]),
  );
  const children = new Map<string | null, RoadmapEditorNode[]>();
  for (const node of nodes) {
    children.set(node.parentKey, [
      ...(children.get(node.parentKey) ?? []),
      node,
    ]);
  }
  const ordered: RoadmapEditorNode[] = [];
  // `roadmapEditorData` guarantees exactly one root.
  const queue = [...(children.get(null) as RoadmapEditorNode[])];
  while (queue.length) {
    const node = queue.shift() as RoadmapEditorNode;
    ordered.push(node);
    queue.push(...(children.get(node.key) ?? []));
  }
  if (existingIds.size)
    await tx.delete(roadmapNodes).where(eq(roadmapNodes.roadmapId, roadmapId));
  await tx.insert(roadmapNodes).values(
    ordered.map((node) => {
      // An omitted advice field keeps the kept node's reviewed value.
      const kept = node.id ? stored.get(node.id) : undefined;
      const learningOutcome =
        node.learningOutcome !== undefined
          ? node.learningOutcome
          : (kept?.learningOutcome ?? null);
      return {
        id: idByKey.get(node.key) as string,
        roadmapId,
        parentId: node.parentKey
          ? (idByKey.get(node.parentKey) as string)
          : null,
        title: node.title,
        position: node.position,
        directAnswer: node.directAnswer,
        learningOutcome,
        // 3x prompt 10: reviewed translations follow their English outcome
        // and are dropped when an editor changes or clears it.
        learningOutcomeLocales:
          kept &&
          learningOutcome !== null &&
          kept.learningOutcome === learningOutcome
            ? (kept.learningOutcomeLocales ?? null)
            : null,
        effortHours:
          node.effortHours !== undefined
            ? node.effortHours
            : node.id
              ? (stored.get(node.id)?.effortHours ?? null)
              : null,
      };
    }),
  );
  const kept = new Set(idByKey.values());
  const removed = [...existingIds].filter((id) => !kept.has(id));
  if (removed.length) {
    const removedArray = sql`array[${sql.join(
      removed.map((id) => sql`${id}::uuid`),
      sql`, `,
    )}]::uuid[]`;
    await tx.execute(sql`
      update prepkit_roadmap_progress
      set completed_node_ids = array(
            select node_id from unnest(completed_node_ids) as node_id
            where node_id <> all(${removedArray})
            order by node_id),
          version = version + 1,
          updated_at = now()
      where roadmap_id = ${roadmapId}
        and completed_node_ids && ${removedArray}
    `);
  }
  const rows = nodes.flatMap((node) =>
    node.resources.map((resource, position) => {
      const nodeId = idByKey.get(node.key) as string;
      if (resource.resourceType === "listing")
        return {
          nodeId,
          position,
          resourceType: "listing",
          listingId: resource.listingId,
        };
      if (resource.resourceType === "question")
        return {
          nodeId,
          position,
          resourceType: "question",
          questionId: resource.questionId,
        };
      return {
        nodeId,
        position,
        resourceType: "external_link",
        externalUrl: resource.externalUrl,
        externalTitle: resource.externalTitle,
        attribution: {
          sourceUrl: resource.externalUrl,
          party: resource.party,
          notice: resource.notice,
        },
      };
    }),
  );
  if (rows.length) await tx.insert(roadmapNodeResources).values(rows);
}

/**
 * Admin roadmap editorial writes. The actor role and the target version are
 * re-read under transaction locks; the editorial audit row makes a retry with
 * the same idempotency key return the first result.
 */
export async function writeRoadmap(db: DB, input: RoadmapWrite) {
  if (input.action === "create") {
    const parsed = roadmapEditorData.safeParse(input.data);
    if (!parsed.success || parsed.data.nodes.some((node) => node.id))
      throw new EditorialError("BAD_REQUEST");
  } else if (!input.id || !input.version) {
    throw new EditorialError("BAD_REQUEST");
  } else if (input.action === "update" && !input.data) {
    throw new EditorialError("BAD_REQUEST");
  }
  const key = createHash("sha256").update(input.idempotencyKey).digest("hex");
  const requestHash = createHash("sha256")
    .update(JSON.stringify(input))
    .digest("hex");
  try {
    return await db.transaction(async (tx) => {
      const [actor] = await tx
        .select()
        .from(memberRoles)
        .where(eq(memberRoles.userId, input.actorId))
        .for("share");
      if (actor?.role !== "admin") throw new EditorialError("FORBIDDEN");
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtext(${`editorial:${input.actorId}:${key}`}))`,
      );
      const [prior] = await tx
        .select()
        .from(editorialAuditEvents)
        .where(
          and(
            eq(editorialAuditEvents.actorUserId, input.actorId),
            eq(editorialAuditEvents.idempotencyKey, key),
          ),
        );
      if (prior) {
        if (prior.requestHash !== requestHash)
          throw new EditorialError("CONFLICT");
        return { id: prior.entityId, replayed: true };
      }
      let entityId: string;
      let version: number;
      if (input.action === "create") {
        const data = roadmapEditorData.parse(input.data);
        await assertTaxonomy(tx, data);
        await assertResources(tx, data.nodes);
        const [created] = await tx
          .insert(roadmaps)
          .values({
            slug: data.slug,
            title: data.title,
            description: data.description,
            roleId: data.roleId,
            topicId: data.topicId,
            origin: "original",
            status: data.status,
          })
          .returning({ id: roadmaps.id });
        if (!created) throw new EditorialError("CONFLICT");
        entityId = created.id;
        version = 1;
        await syncTree(tx, entityId, data.nodes);
      } else {
        const [target] = await tx
          .select()
          .from(roadmaps)
          .where(eq(roadmaps.id, input.id as string))
          .for("update");
        if (!target) throw new EditorialError("NOT_FOUND");
        if (target.version !== input.version)
          throw new EditorialError("CONFLICT");
        entityId = target.id;
        version = target.version + 1;
        if (input.action === "retire") {
          await tx
            .update(roadmaps)
            .set({ status: "retired", version, updatedAt: new Date() })
            .where(eq(roadmaps.id, target.id));
        } else if (target.origin === "derived") {
          const parsed = derivedRoadmapEditorData.safeParse(input.data);
          if (!parsed.success) throw new EditorialError("BAD_REQUEST");
          await assertTaxonomy(tx, parsed.data);
          await tx
            .update(roadmaps)
            .set({ ...parsed.data, version, updatedAt: new Date() })
            .where(eq(roadmaps.id, target.id));
        } else {
          const parsed = roadmapEditorData.safeParse(input.data);
          if (!parsed.success || parsed.data.slug !== target.slug)
            throw new EditorialError("BAD_REQUEST");
          await assertTaxonomy(tx, parsed.data);
          await assertResources(tx, parsed.data.nodes);
          await tx
            .update(roadmaps)
            .set({
              title: parsed.data.title,
              description: parsed.data.description,
              roleId: parsed.data.roleId,
              topicId: parsed.data.topicId,
              status: parsed.data.status,
              version,
              updatedAt: new Date(),
            })
            .where(eq(roadmaps.id, target.id));
          await syncTree(tx, target.id, parsed.data.nodes);
        }
      }
      await tx.insert(editorialAuditEvents).values({
        actorUserId: input.actorId,
        aggregate: "roadmap",
        entityId,
        action: input.action,
        reason: input.reason,
        idempotencyKey: key,
        requestHash,
      });
      return { id: entityId, version, replayed: false };
    });
  } catch (error) {
    if (error instanceof EditorialError) throw error;
    const code =
      (error as { code?: string; cause?: { code?: string } }).cause?.code ??
      (error as { code?: string }).code;
    if (code === "23505" || code === "40001" || code === "40P01")
      throw new EditorialError("CONFLICT");
    if (code === "23514" || code === "23503")
      throw new EditorialError("BAD_REQUEST");
    throw error;
  }
}
