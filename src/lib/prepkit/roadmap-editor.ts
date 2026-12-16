import { z } from "zod";

import { listingSlug } from "./listings";

/**
 * Roadmap write contract (prompt 39). Editors write original roadmaps
 * only. A derived (ingested) roadmap keeps its provenance, title, description
 * and tree; an admin may change only its status and taxonomy.
 */
export const ROADMAP_STATUSES = ["pending", "approved", "retired"] as const;
export const ROADMAP_EDITOR_MAX_NODES = 300;
export const ROADMAP_EDITOR_MAX_RESOURCES = 30;

const registryId = z.string().min(1).max(80);
const nodeKey = z.string().min(1).max(64);
const httpUrl = z
  .string()
  .max(2048)
  .url()
  .refine((value) => {
    const parsed = new URL(value);
    return (
      ["https:", "http:"].includes(parsed.protocol) &&
      !parsed.username &&
      !parsed.password
    );
  });

export const roadmapEditorResource = z.discriminatedUnion("resourceType", [
  z
    .object({
      resourceType: z.literal("listing"),
      listingId: z.string().uuid(),
    })
    .strict(),
  z
    .object({
      resourceType: z.literal("question"),
      questionId: z.string().uuid(),
    })
    .strict(),
  z
    .object({
      resourceType: z.literal("external_link"),
      externalUrl: httpUrl,
      externalTitle: z.string().trim().min(1).max(200),
      party: z.string().trim().min(1).max(200),
      notice: z.string().trim().min(1).max(2000),
    })
    .strict(),
]);
export type RoadmapEditorResource = z.infer<typeof roadmapEditorResource>;

/** Same bounds as `prepkit_roadmap_nodes_value_check`. */
export const roadmapLearningOutcome = z.string().trim().min(10).max(500);
export const roadmapEffortHours = z.number().int().min(1).max(400);

/**
 * 3x prompt 10: reviewed translations of a node's learning outcome for the
 * seven non-English locales (same bounds as
 * `prepkit_roadmap_nodes_outcome_locales_check`). English stays in
 * `learningOutcome`.
 */
export const ROADMAP_OUTCOME_LOCALES = [
  "es",
  "fr",
  "de",
  "ar",
  "ru",
  "zh",
  "ja",
] as const;
export const roadmapOutcomeLocales = z
  .object({
    es: roadmapLearningOutcome,
    fr: roadmapLearningOutcome,
    de: roadmapLearningOutcome,
    ar: roadmapLearningOutcome,
    ru: roadmapLearningOutcome,
    zh: roadmapLearningOutcome,
    ja: roadmapLearningOutcome,
  })
  .strict();
export type RoadmapOutcomeLocales = z.infer<typeof roadmapOutcomeLocales>;

/**
 * One node of the flat editor tree. `id` keeps an existing node (and every
 * member's progress on it); `key` names a node inside this request so
 * children can point at new parents before they have ids.
 */
export const roadmapEditorNode = z
  .object({
    key: nodeKey,
    id: z.string().uuid().optional(),
    parentKey: nodeKey.nullable(),
    title: z.string().trim().min(1).max(200),
    directAnswer: z.string().trim().min(1).max(1000),
    // 3x prompt 02: PrepKit-authored advice. Absent keeps the stored value;
    // null clears it. Unknown stays null, never a default estimate.
    learningOutcome: roadmapLearningOutcome.nullable().optional(),
    effortHours: roadmapEffortHours.nullable().optional(),
    position: z.number().int().min(0).max(10_000),
    resources: z.array(roadmapEditorResource).max(ROADMAP_EDITOR_MAX_RESOURCES),
  })
  .strict();
export type RoadmapEditorNode = z.infer<typeof roadmapEditorNode>;

export const roadmapEditorData = z
  .object({
    slug: listingSlug,
    title: z.string().trim().min(1).max(200),
    description: z.string().trim().min(1).max(4000),
    roleId: registryId,
    topicId: registryId.nullable(),
    status: z.enum(["pending", "approved"]),
    nodes: z.array(roadmapEditorNode).min(1).max(ROADMAP_EDITOR_MAX_NODES),
  })
  .strict()
  .superRefine((value, ctx) => {
    const issue = (message: string) =>
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["nodes"], message });
    const keys = new Map(value.nodes.map((node) => [node.key, node]));
    if (keys.size !== value.nodes.length) return issue("Duplicate node key");
    const ids = value.nodes.flatMap((node) => (node.id ? [node.id] : []));
    if (new Set(ids).size !== ids.length) return issue("Duplicate node id");
    const siblings = new Set(
      value.nodes.map((node) => `${node.parentKey}\u0000${node.position}`),
    );
    if (siblings.size !== value.nodes.length)
      return issue("Duplicate sibling position");
    const roots = value.nodes.filter((node) => node.parentKey === null);
    if (roots.length !== 1) return issue("Exactly one root node");
    for (const node of value.nodes) {
      if (node.parentKey !== null && !keys.has(node.parentKey))
        return issue("Unknown parent node");
    }
    // Every node must reach the root without revisiting a node.
    for (const node of value.nodes) {
      const seen = new Set<string>();
      let cursor: RoadmapEditorNode | undefined = node;
      while (cursor && cursor.parentKey !== null) {
        if (seen.has(cursor.key)) return issue("Node cycle");
        seen.add(cursor.key);
        cursor = keys.get(cursor.parentKey);
      }
    }
  });
export type RoadmapEditorData = z.infer<typeof roadmapEditorData>;

/** The only fields an admin may change on a derived (ingested) roadmap. */
export const derivedRoadmapEditorData = z
  .object({
    roleId: registryId,
    topicId: registryId.nullable(),
    status: z.enum(["pending", "approved"]),
  })
  .strict();
export type DerivedRoadmapEditorData = z.infer<typeof derivedRoadmapEditorData>;
