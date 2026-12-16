import { z } from "zod";

import { ROLE_IDS, TOPIC_IDS } from "./registries";
import {
  ROADMAP_EDITOR_MAX_NODES,
  ROADMAP_EDITOR_MAX_RESOURCES,
  type RoadmapEditorData,
  type RoadmapEditorNode,
  roadmapEditorData,
  roadmapEffortHours,
  roadmapLearningOutcome,
  roadmapOutcomeLocales,
} from "./roadmap-editor";
import { RESERVED_SLUGS, slugify } from "./slugs";

/**
 * Reviewed roadmap seed definitions (prompt 61, P1.5; versioned by 3x
 * prompt 10). The file in `data/prepkit-seed/roadmap-definitions.json`
 * names its targets by stable slug; the apply step resolves them against
 * approved rows only. A roadmap the seeder did not create, or one an editor
 * changed after seeding, is reported as `exists` and left alone. A
 * seed-owned roadmap at an older revision only gains values: its tree, node
 * ids, titles, answers and member progress never change.
 */
export const ROADMAP_SEED_VERSION = 2 as const;
/** File format 1 is the prompt 61 snapshot; format 2 adds node value. */
export const ROADMAP_SEED_FILE_VERSIONS = [1, ROADMAP_SEED_VERSION] as const;
/** Revision at which every node must carry outcome, effort and locales. */
export const ROADMAP_VALUE_REVISION = 2;

const slug = z
  .string()
  .min(1)
  .max(80)
  .refine((value) => slugify(value) === value && !RESERVED_SLUGS.has(value));
const key = z.string().min(1).max(64);
const sha = z.string().regex(/^[a-f0-9]{40}$/);

export const roadmapSeedTarget = z
  .object({ kind: z.enum(["listing", "question"]), slug })
  .strict();
export type RoadmapSeedTarget = z.infer<typeof roadmapSeedTarget>;

export const roadmapSeedNode = z
  .object({
    key,
    parentKey: key.nullable(),
    title: z.string().trim().min(1).max(200),
    directAnswer: z.string().trim().min(1).max(1000),
    learningOutcome: roadmapLearningOutcome.nullable().optional(),
    /** Reviewed translations of `learningOutcome` (3x prompt 10). */
    learningOutcomeLocales: roadmapOutcomeLocales.optional(),
    effortHours: roadmapEffortHours.nullable().optional(),
    position: z.number().int().min(0).max(10_000),
    targets: z.array(roadmapSeedTarget).max(ROADMAP_EDITOR_MAX_RESOURCES),
    /**
     * Recorded instead of padding: the catalog has fewer than two relevant
     * approved records for this step (3x prompt 10).
     */
    support: z
      .object({
        level: z.literal("weak"),
        reason: z.string().trim().min(20).max(500),
      })
      .strict()
      .optional(),
  })
  .strict();
export type RoadmapSeedNode = z.infer<typeof roadmapSeedNode>;

/**
 * Provenance for a roadmap derived from a pinned repository file. The apply
 * step re-reads that file from the hash-verified recording and refuses the
 * definition when its question set differs.
 */
export const roadmapSeedProvenance = z
  .object({
    sourceId: z.string().min(1).max(80),
    sourceCommit: sha,
    sourcePath: z.string().min(1).max(300),
    license: z.string().min(1).max(40),
    modificationNote: z.string().trim().min(20).max(1000),
    collection: z
      .object({
        listMembership: z.string().min(1).max(40),
        size: z.number().int().min(1).max(500),
      })
      .strict(),
  })
  .strict();

export const roadmapSeedSelection = z.discriminatedUnion("mode", [
  /** Every target must resolve; used for a named external collection. */
  z
    .object({ mode: z.literal("all-targets") })
    .strict(),
  /** Create when at least this many nodes keep a resolved target. */
  z
    .object({
      mode: z.literal("minimum-nodes"),
      minimumResolvedNodes: z.number().int().min(1).max(300),
    })
    .strict(),
]);

export const roadmapSeedDefinition = z
  .object({
    slug,
    /** Reviewed content revision; absent means the prompt 61 revision 1. */
    revision: z.number().int().min(1).max(100).optional(),
    title: z.string().trim().min(1).max(200),
    description: z.string().trim().min(1).max(4000),
    roleId: z.enum(ROLE_IDS),
    topicId: z.enum(TOPIC_IDS).nullable(),
    origin: z.enum(["original", "derived"]),
    provenance: roadmapSeedProvenance.optional(),
    selection: roadmapSeedSelection,
    nodes: z.array(roadmapSeedNode).min(1).max(ROADMAP_EDITOR_MAX_NODES),
  })
  .strict();
export type RoadmapSeedDefinition = z.infer<typeof roadmapSeedDefinition>;

export const definitionRevision = (definition: RoadmapSeedDefinition) =>
  definition.revision ?? 1;

/** Value rules for a revision-2 node: outcome, locales, effort, support. */
export function nodeValueIssues(node: RoadmapSeedNode): string[] {
  const issues: string[] = [];
  if (!node.learningOutcome) issues.push(`missing-outcome:${node.key}`);
  if (!node.learningOutcomeLocales)
    issues.push(`missing-outcome-locales:${node.key}`);
  if (!node.effortHours) issues.push(`missing-effort:${node.key}`);
  if (node.targets.length < 2 && !node.support)
    issues.push(`unsupported-node:${node.key}`);
  if (node.targets.length >= 2 && node.support)
    issues.push(`needless-support-note:${node.key}`);
  return issues;
}

export function treeIssues(nodes: readonly RoadmapSeedNode[]): string[] {
  const issues: string[] = [];
  const byKey = new Map(nodes.map((node) => [node.key, node]));
  if (byKey.size !== nodes.length) issues.push("duplicate-node-key");
  const roots = nodes.filter((node) => node.parentKey === null);
  if (roots.length !== 1) issues.push("root-count");
  for (const node of nodes)
    if (node.parentKey !== null && !byKey.has(node.parentKey))
      issues.push(`unknown-parent:${node.key}`);
  const siblings = new Set(
    nodes.map((node) => `${node.parentKey}\u0000${node.position}`),
  );
  if (siblings.size !== nodes.length) issues.push("duplicate-sibling-position");
  for (const node of nodes) {
    const seen = new Set<string>();
    let cursor: RoadmapSeedNode | undefined = node;
    while (cursor && cursor.parentKey !== null) {
      if (seen.has(cursor.key)) {
        issues.push(`cycle:${node.key}`);
        break;
      }
      seen.add(cursor.key);
      cursor = byKey.get(cursor.parentKey);
    }
  }
  for (const node of nodes) {
    const targets = node.targets.map((t) => `${t.kind}:${t.slug}`);
    if (new Set(targets).size !== targets.length)
      issues.push(`duplicate-target:${node.key}`);
  }
  return issues;
}

export const roadmapSeedFile = z
  .object({
    version: z.union([z.literal(1), z.literal(ROADMAP_SEED_VERSION)]),
    reviewedAt: z.string().datetime(),
    roadmaps: z.array(roadmapSeedDefinition).min(1).max(50),
  })
  .strict()
  .superRefine((file, ctx) => {
    const slugs = file.roadmaps.map((roadmap) => roadmap.slug);
    if (new Set(slugs).size !== slugs.length)
      ctx.addIssue({ code: "custom", message: "duplicate-roadmap-slug" });
    file.roadmaps.forEach((roadmap, index) => {
      const path = ["roadmaps", index];
      if ((roadmap.origin === "derived") !== Boolean(roadmap.provenance))
        ctx.addIssue({ code: "custom", path, message: "provenance-origin" });
      if (
        roadmap.origin === "derived" &&
        roadmap.selection.mode !== "all-targets"
      )
        ctx.addIssue({ code: "custom", path, message: "derived-needs-all" });
      for (const issue of treeIssues(roadmap.nodes))
        ctx.addIssue({ code: "custom", path, message: issue });
      if (file.version === 1 && roadmap.revision !== undefined)
        ctx.addIssue({ code: "custom", path, message: "revision-needs-v2" });
      for (const node of roadmap.nodes)
        if (node.learningOutcomeLocales && !node.learningOutcome)
          ctx.addIssue({
            code: "custom",
            path,
            message: "locales-need-outcome",
          });
      if (definitionRevision(roadmap) >= ROADMAP_VALUE_REVISION)
        for (const node of roadmap.nodes)
          for (const issue of nodeValueIssues(node))
            ctx.addIssue({ code: "custom", path, message: issue });
    });
  });
export type RoadmapSeedFile = z.infer<typeof roadmapSeedFile>;

/** Parse and check every tree invariant; throws a ZodError on failure. */
export function validateRoadmapSeed(raw: unknown): RoadmapSeedFile {
  return roadmapSeedFile.parse(raw);
}

const stable = (value: unknown) => JSON.stringify(value ?? null);

/** Listing slugs targeted by any node of a reviewed file. */
export function listingTargetSlugs(file: RoadmapSeedFile): Set<string> {
  return new Set(
    file.roadmaps.flatMap((roadmap) =>
      roadmap.nodes.flatMap((node) =>
        node.targets
          .filter((target) => target.kind === "listing")
          .map((target) => target.slug),
      ),
    ),
  );
}

/**
 * Carry-forward contract (3x prompt 10): every roadmap in the reviewed
 * previous file stays in the next file with the same reviewed fields, the
 * same tree (no added or removed node keys) and its old targets as a prefix
 * of the new ones. Anything that differs needs a higher revision.
 *
 * Content-depth 2026-12-10: `withdrawn` names listing slugs that are no
 * longer approved (for example retired by the audited link quarantine). Only
 * such a listing target may leave an old node; the remaining old targets
 * must still be the prefix, in order. A caller derives the set from the
 * reviewed catalog, never from the definition file, so an approved target
 * can never be dropped this way.
 */
export function carryForwardIssues(
  previous: RoadmapSeedFile,
  next: RoadmapSeedFile,
  withdrawn: ReadonlySet<string> = new Set(),
): string[] {
  const issues: string[] = [];
  const bySlug = new Map(
    next.roadmaps.map((roadmap) => [roadmap.slug, roadmap]),
  );
  for (const before of previous.roadmaps) {
    const after = bySlug.get(before.slug);
    if (!after) {
      issues.push(`dropped:${before.slug}`);
      continue;
    }
    for (const field of [
      "title",
      "description",
      "roleId",
      "topicId",
      "origin",
      "provenance",
      "selection",
    ] as const)
      if (stable(before[field]) !== stable(after[field]))
        issues.push(`changed-${field}:${before.slug}`);
    const nodes = new Map(after.nodes.map((node) => [node.key, node]));
    if (nodes.size !== before.nodes.length)
      issues.push(`changed-tree:${before.slug}`);
    let changed = false;
    for (const node of before.nodes) {
      const next = nodes.get(node.key);
      if (!next) {
        issues.push(`changed-tree:${before.slug}:${node.key}`);
        continue;
      }
      for (const field of [
        "parentKey",
        "title",
        "directAnswer",
        "position",
      ] as const)
        if (stable(node[field]) !== stable(next[field]))
          issues.push(`changed-node-${field}:${before.slug}:${node.key}`);
      for (const field of ["learningOutcome", "effortHours"] as const)
        if (node[field] != null && stable(node[field]) !== stable(next[field]))
          issues.push(`changed-node-${field}:${before.slug}:${node.key}`);
      const kept = node.targets.filter(
        (target) => !(target.kind === "listing" && withdrawn.has(target.slug)),
      );
      const prefix = next.targets.slice(0, kept.length);
      if (stable(prefix) !== stable(kept))
        issues.push(`changed-targets:${before.slug}:${node.key}`);
      if (stable(node) !== stable(next)) changed = true;
    }
    if (changed && definitionRevision(after) <= definitionRevision(before))
      issues.push(`revision-not-raised:${before.slug}`);
  }
  return issues;
}

export type RoadmapSeedLookup = {
  listings: ReadonlyMap<string, string>;
  questions: ReadonlyMap<string, string>;
};

export type RoadmapSeedResolution = {
  slug: string;
  create: boolean;
  reason: "ready" | "unresolved-targets" | "below-minimum" | "empty";
  resolvedNodes: number;
  totalTargets: number;
  resolvedTargets: number;
  unresolved: Array<{ nodeKey: string } & RoadmapSeedTarget>;
  droppedNodes: string[];
  data: RoadmapEditorData | null;
};

/**
 * Pure resolution of one definition against approved slug-to-id maps.
 * Unresolved targets are skipped and reported, never invented. A leaf left
 * with no target is dropped; a heading survives only through a descendant.
 */
export function resolveRoadmapTargets(
  definition: RoadmapSeedDefinition,
  lookup: RoadmapSeedLookup,
) {
  const unresolved: RoadmapSeedResolution["unresolved"] = [];
  const resources = new Map<string, RoadmapEditorNode["resources"]>();
  let resolvedTargets = 0;
  for (const node of definition.nodes) {
    const list: RoadmapEditorNode["resources"] = [];
    for (const target of node.targets) {
      const id =
        target.kind === "listing"
          ? lookup.listings.get(target.slug)
          : lookup.questions.get(target.slug);
      if (!id) {
        unresolved.push({ nodeKey: node.key, ...target });
        continue;
      }
      resolvedTargets++;
      list.push(
        target.kind === "listing"
          ? { resourceType: "listing", listingId: id }
          : { resourceType: "question", questionId: id },
      );
    }
    resources.set(node.key, list);
  }
  return { resources, unresolved, resolvedTargets };
}

export function resolveRoadmapSeed(
  definition: RoadmapSeedDefinition,
  lookup: RoadmapSeedLookup,
): RoadmapSeedResolution {
  const { resources, unresolved, resolvedTargets } = resolveRoadmapTargets(
    definition,
    lookup,
  );
  const children = new Map<string, RoadmapSeedNode[]>();
  for (const node of definition.nodes)
    if (node.parentKey !== null)
      children.set(node.parentKey, [
        ...(children.get(node.parentKey) ?? []),
        node,
      ]);
  const kept = new Set<string>();
  const visit = (node: RoadmapSeedNode): boolean => {
    let survives = (resources.get(node.key) ?? []).length > 0;
    for (const child of children.get(node.key) ?? [])
      if (visit(child)) survives = true;
    if (survives) kept.add(node.key);
    return survives;
  };
  const root = definition.nodes.find((node) => node.parentKey === null);
  if (root) visit(root);
  const nodes: RoadmapEditorNode[] = definition.nodes
    .filter((node) => kept.has(node.key))
    .map((node) => ({
      key: node.key,
      parentKey: node.parentKey,
      title: node.title,
      directAnswer: node.directAnswer,
      ...(node.learningOutcome !== undefined
        ? { learningOutcome: node.learningOutcome }
        : {}),
      ...(node.effortHours !== undefined
        ? { effortHours: node.effortHours }
        : {}),
      position: node.position,
      resources: resources.get(node.key) ?? [],
    }));
  const resolvedNodes = nodes.filter((node) => node.resources.length).length;
  const totalTargets = definition.nodes.reduce(
    (sum, node) => sum + node.targets.length,
    0,
  );
  const base = {
    slug: definition.slug,
    resolvedNodes,
    totalTargets,
    resolvedTargets,
    unresolved,
    droppedNodes: definition.nodes
      .filter((node) => !kept.has(node.key))
      .map((node) => node.key),
  };
  const reason: RoadmapSeedResolution["reason"] =
    nodes.length === 0
      ? "empty"
      : definition.selection.mode === "all-targets"
        ? unresolved.length
          ? "unresolved-targets"
          : "ready"
        : resolvedNodes < definition.selection.minimumResolvedNodes
          ? "below-minimum"
          : "ready";
  if (reason !== "ready") return { ...base, create: false, reason, data: null };
  const data = roadmapEditorData.parse({
    slug: definition.slug,
    title: definition.title,
    description: definition.description,
    roleId: definition.roleId,
    topicId: definition.topicId,
    status: "approved",
    nodes,
  });
  return { ...base, create: true, reason, data };
}
