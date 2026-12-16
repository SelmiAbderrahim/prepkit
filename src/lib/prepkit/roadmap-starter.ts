import { z } from "zod";

import type { RoadmapSeedDefinition, RoadmapSeedFile } from "./roadmap-seed";

/**
 * Prompt 68: starter tracks. For each PrepKit-written roadmap an editor
 * picks the few foundational steps a newcomer needs first. The pick lives in
 * `data/prepkit-seed/roadmap-starter.json`, beside the versioned
 * definitions, and `pnpm seed:prepkit roadmap-starter` writes it to the
 * `starter` flag of those step nodes. A starter track adds no URL: it is a
 * view of the same steps, so progress is shared with the full roadmap.
 *
 * Only `origin: "original"` roadmaps can have one. A subset of a derived
 * (licensed) roadmap would be a modification nothing authorizes.
 */
export const ROADMAP_STARTER_FILE_VERSION = 1 as const;
export const ROADMAP_STARTER_MIN_STEPS = 3;
export const ROADMAP_STARTER_MAX_STEPS = 8;
/** A starter track takes at most this share of the roadmap's hours. */
export const ROADMAP_STARTER_HOURS_SHARE = 0.5;
/** Steps need at least this many reviewed targets (no weak steps). */
export const ROADMAP_STARTER_MIN_TARGETS = 2;
/** `/roadmaps/start` is the path picker; no roadmap or role page may own it. */
export const ROADMAP_START_SLUG = "start";

const slug = z
  .string()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
  .max(80);

export const roadmapStarterFile = z
  .object({
    version: z.literal(ROADMAP_STARTER_FILE_VERSION),
    reviewedAt: z.string().datetime(),
    roadmaps: z
      .array(
        z
          .object({
            slug,
            steps: z.array(z.string().min(1).max(64)).max(50),
          })
          .strict(),
      )
      .max(50),
  })
  .strict();
export type RoadmapStarterFile = z.infer<typeof roadmapStarterFile>;

/** Steps of a definition (a node with a parent and no children), in page order. */
export function definitionSteps(
  definition: RoadmapSeedDefinition,
): RoadmapSeedDefinition["nodes"] {
  const children = new Map<string, RoadmapSeedDefinition["nodes"]>();
  for (const node of definition.nodes)
    if (node.parentKey !== null)
      children.set(node.parentKey, [
        ...(children.get(node.parentKey) ?? []),
        node,
      ]);
  for (const list of children.values())
    list.sort((a, b) => a.position - b.position || a.key.localeCompare(b.key));
  const out: RoadmapSeedDefinition["nodes"] = [];
  const visit = (key: string, isRoot: boolean) => {
    const below = children.get(key) ?? [];
    if (!isRoot && below.length === 0) {
      const node = definition.nodes.find((item) => item.key === key);
      if (node) out.push(node);
      return;
    }
    for (const child of below) visit(child.key, false);
  };
  const root = definition.nodes.find((node) => node.parentKey === null);
  if (root) visit(root.key, true);
  return out;
}

/**
 * Database-free checks of a starter file against the reviewed definitions.
 * Returns issue codes with slugs and keys only; an empty list means valid.
 * `rolePageSlugs` are the reviewed role directory page slugs, which share
 * the `/roadmaps/` namespace.
 */
export function roadmapStarterIssues(
  file: RoadmapStarterFile,
  definitions: RoadmapSeedFile,
  rolePageSlugs: Iterable<string> = [],
): string[] {
  const issues: string[] = [];
  for (const definition of definitions.roadmaps)
    if (definition.slug === ROADMAP_START_SLUG)
      issues.push(`reserved-slug:roadmap:${definition.slug}`);
  for (const page of rolePageSlugs)
    if (page === ROADMAP_START_SLUG)
      issues.push(`reserved-slug:role-page:${page}`);
  const bySlug = new Map(definitions.roadmaps.map((r) => [r.slug, r]));
  const seen = new Set<string>();
  for (const entry of file.roadmaps) {
    if (seen.has(entry.slug)) issues.push(`duplicate-roadmap:${entry.slug}`);
    seen.add(entry.slug);
    const definition = bySlug.get(entry.slug);
    if (!definition) {
      issues.push(`unknown-roadmap:${entry.slug}`);
      continue;
    }
    if (definition.origin !== "original") {
      issues.push(`not-original:${entry.slug}`);
      continue;
    }
    if (
      entry.steps.length < ROADMAP_STARTER_MIN_STEPS ||
      entry.steps.length > ROADMAP_STARTER_MAX_STEPS
    )
      issues.push(`step-count:${entry.slug}:${entry.steps.length}`);
    const steps = definitionSteps(definition);
    const order = new Map(steps.map((node, index) => [node.key, index]));
    const keys = new Set<string>();
    let last = -1;
    let ordered = true;
    for (const key of entry.steps) {
      if (keys.has(key)) issues.push(`duplicate-step:${entry.slug}:${key}`);
      keys.add(key);
      const index = order.get(key);
      if (index === undefined) {
        issues.push(`not-a-step:${entry.slug}:${key}`);
        continue;
      }
      if (index <= last) ordered = false;
      last = Math.max(last, index);
      const node = steps[index] as (typeof steps)[number];
      if (node.support?.level === "weak")
        issues.push(`weak-step:${entry.slug}:${key}`);
      if (node.targets.length < ROADMAP_STARTER_MIN_TARGETS)
        issues.push(`few-targets:${entry.slug}:${key}`);
    }
    if (!ordered) issues.push(`out-of-order:${entry.slug}`);
    const hours = (nodes: typeof steps) =>
      nodes.every((node) => typeof node.effortHours === "number")
        ? nodes.reduce((sum, node) => sum + (node.effortHours ?? 0), 0)
        : null;
    const total = hours(steps);
    const picked = hours(steps.filter((node) => keys.has(node.key)));
    if (total === null || picked === null)
      issues.push(`missing-effort:${entry.slug}`);
    else if (picked > total * ROADMAP_STARTER_HOURS_SHARE)
      issues.push(`hours-cap:${entry.slug}:${picked}/${total}`);
  }
  return issues;
}

/** Parse and check; throws `roadmap-starter-invalid` with the issue list. */
export function validateRoadmapStarter(
  raw: unknown,
  definitions: RoadmapSeedFile,
  rolePageSlugs: Iterable<string> = [],
): RoadmapStarterFile {
  const parsed = roadmapStarterFile.safeParse(raw);
  if (!parsed.success) throw new Error("roadmap-starter-invalid\nschema");
  const issues = roadmapStarterIssues(parsed.data, definitions, rolePageSlugs);
  if (issues.length)
    throw new Error(`roadmap-starter-invalid\n${issues.join("\n")}`);
  return parsed.data;
}
