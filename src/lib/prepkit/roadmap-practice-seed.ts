import { z } from "zod";

import type { RoadmapSeedFile } from "./roadmap-seed";

/**
 * Prompt 64 P1-2 / P2-1: the reviewed "Check yourself" questions of each
 * PrepKit-written roadmap step, kept beside the roadmap definitions in
 * `data/prepkit-seed/roadmap-practice.json`. A step names one to three
 * PrepKit original practice questions by slug. The file extends the step
 * model without touching the versioned definitions (whose tree and node
 * values carry their own revision contract), and it is applied by
 * `pnpm seed:prepkit roadmap-practice`, which resolves every slug against
 * approved questions and refuses the whole file on any unknown,
 * unapproved or misplaced entry.
 */
export const ROADMAP_PRACTICE_MAX = 3;

const slug = z
  .string()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
  .max(120);

export const roadmapPracticeStep = z
  .object({
    key: z.string().min(1).max(64),
    practice: z
      .array(slug)
      .min(1)
      .max(ROADMAP_PRACTICE_MAX)
      .refine((ids) => new Set(ids).size === ids.length, "duplicate question"),
  })
  .strict();

export const roadmapPracticeFile = z
  .object({
    version: z.literal(1),
    reviewedAt: z.string().datetime(),
    roadmaps: z
      .array(
        z.object({ slug, steps: z.array(roadmapPracticeStep).min(1) }).strict(),
      )
      .min(1),
  })
  .strict();
export type RoadmapPracticeFile = z.infer<typeof roadmapPracticeFile>;

/**
 * Database-free checks: every roadmap is a PrepKit-written definition,
 * every key is a real step of it (not the root, not a section with
 * children), each step appears once, and every slug is a known question.
 * `approved` answers whether a question slug is approved; unknown and
 * unapproved slugs are both issues.
 */
export function roadmapPracticeIssues(
  file: RoadmapPracticeFile,
  definitions: RoadmapSeedFile,
  approved: (slug: string) => boolean,
): string[] {
  const issues: string[] = [];
  const bySlug = new Map(definitions.roadmaps.map((r) => [r.slug, r]));
  const seen = new Set<string>();
  for (const roadmap of file.roadmaps) {
    if (seen.has(roadmap.slug))
      issues.push(`duplicate-roadmap:${roadmap.slug}`);
    seen.add(roadmap.slug);
    const definition = bySlug.get(roadmap.slug);
    if (!definition || definition.origin !== "original") {
      issues.push(`not-prepkit-roadmap:${roadmap.slug}`);
      continue;
    }
    const parents = new Set(definition.nodes.map((node) => node.parentKey));
    const nodes = new Map(definition.nodes.map((node) => [node.key, node]));
    const keys = new Set<string>();
    for (const step of roadmap.steps) {
      const node = nodes.get(step.key);
      if (keys.has(step.key))
        issues.push(`duplicate-step:${roadmap.slug}:${step.key}`);
      keys.add(step.key);
      if (!node || node.parentKey === null || parents.has(node.key))
        issues.push(`not-a-step:${roadmap.slug}:${step.key}`);
      for (const question of step.practice)
        if (!approved(question))
          issues.push(
            `unapproved-question:${roadmap.slug}:${step.key}:${question}`,
          );
    }
  }
  return issues;
}
