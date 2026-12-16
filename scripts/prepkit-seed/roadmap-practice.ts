import { createHash } from "node:crypto";
import { and, count, eq, inArray } from "drizzle-orm";
import { z } from "zod";

import {
  type RoadmapPracticeFile,
  roadmapPracticeFile,
  roadmapPracticeIssues,
} from "../../src/lib/prepkit/roadmap-practice-seed";
import { validateRoadmapSeed } from "../../src/lib/prepkit/roadmap-seed";
import type { DB } from "../../src/server/db/client";
import * as schema from "../../src/server/db/schema";
import { matchStoredNodes } from "./roadmaps";

/**
 * Prompt 64 P1-2: apply the reviewed "Check yourself" questions. Every slug
 * must name an approved PrepKit original question and every key a step of
 * a PrepKit-written definition, or nothing is written. For each listed
 * roadmap the file is the whole truth: a step's rows are replaced when they
 * differ and rows of steps the file no longer lists are removed. A roadmap
 * that is missing, or whose stored tree no longer matches its definition
 * (an editor changed it), is skipped and reported rather than guessed at.
 * One transaction; `dryRun` rolls back after the report.
 */
export const ROADMAP_PRACTICE_FILE = "data/prepkit-seed/roadmap-practice.json";
const REASON = "Prompt 64 P1-2 reviewed roadmap practice questions.";
const sha256 = (value: string) =>
  createHash("sha256").update(value).digest("hex");

export type RoadmapPracticeOutcome = {
  slug: string;
  outcome: "applied" | "unchanged" | "skipped-missing" | "skipped-drift";
  steps: number;
  rows: number;
};

export async function applyRoadmapPractice(
  db: DB,
  actorId: string,
  raw: unknown,
  definitionsRaw: unknown,
  options: { dryRun?: boolean } = {},
) {
  z.string().uuid().parse(actorId);
  const file: RoadmapPracticeFile = roadmapPracticeFile.parse(raw);
  const definitions = validateRoadmapSeed(definitionsRaw);
  const wanted = [
    ...new Set(
      file.roadmaps.flatMap((r) => r.steps.flatMap((step) => step.practice)),
    ),
  ];
  const approvedRows = await db
    .select({
      id: schema.originalQuestions.id,
      slug: schema.originalQuestions.slug,
    })
    .from(schema.originalQuestions)
    .where(
      and(
        inArray(schema.originalQuestions.slug, wanted),
        eq(schema.originalQuestions.status, "approved"),
      ),
    );
  const questionId = new Map(approvedRows.map((row) => [row.slug, row.id]));
  const issues = roadmapPracticeIssues(file, definitions, (slug) =>
    questionId.has(slug),
  );
  if (issues.length)
    throw new Error(`roadmap-practice-invalid\n${issues.join("\n")}`);

  const report: RoadmapPracticeOutcome[] = [];
  const rollback = new Error("roadmap-practice-dry-run");
  try {
    await db.transaction(async (tx) => {
      for (const entry of file.roadmaps) {
        const definition = definitions.roadmaps.find(
          (item) => item.slug === entry.slug,
        );
        const [roadmap] = await tx
          .select({ id: schema.roadmaps.id })
          .from(schema.roadmaps)
          .where(eq(schema.roadmaps.slug, entry.slug))
          .for("update");
        const steps = entry.steps.length;
        if (!roadmap || !definition) {
          report.push({
            slug: entry.slug,
            outcome: "skipped-missing",
            steps,
            rows: 0,
          });
          continue;
        }
        const stored = await tx
          .select({
            id: schema.roadmapNodes.id,
            parentId: schema.roadmapNodes.parentId,
            title: schema.roadmapNodes.title,
            position: schema.roadmapNodes.position,
            learningOutcome: schema.roadmapNodes.learningOutcome,
            learningOutcomeLocales: schema.roadmapNodes.learningOutcomeLocales,
            effortHours: schema.roadmapNodes.effortHours,
          })
          .from(schema.roadmapNodes)
          .where(eq(schema.roadmapNodes.roadmapId, roadmap.id));
        const { matched, notPresent, drift } = matchStoredNodes(
          definition,
          stored,
        );
        if (
          drift ||
          entry.steps.some(
            (step) => notPresent.includes(step.key) || !matched.has(step.key),
          )
        ) {
          report.push({
            slug: entry.slug,
            outcome: "skipped-drift",
            steps,
            rows: 0,
          });
          continue;
        }
        const desired = entry.steps.flatMap((step) =>
          step.practice.map((slug, position) => ({
            nodeId: matched.get(step.key)?.id as string,
            questionId: questionId.get(slug) as string,
            position,
          })),
        );
        const nodeIds = stored.map((node) => node.id);
        const current = await tx
          .select({
            nodeId: schema.roadmapNodePractice.nodeId,
            questionId: schema.roadmapNodePractice.questionId,
            position: schema.roadmapNodePractice.position,
          })
          .from(schema.roadmapNodePractice)
          .where(inArray(schema.roadmapNodePractice.nodeId, nodeIds));
        const key = (rows: typeof desired) =>
          rows
            .map((row) => `${row.nodeId}:${row.position}:${row.questionId}`)
            .sort()
            .join("|");
        if (key(current) === key(desired)) {
          report.push({
            slug: entry.slug,
            outcome: "unchanged",
            steps,
            rows: desired.length,
          });
          continue;
        }
        await tx
          .delete(schema.roadmapNodePractice)
          .where(inArray(schema.roadmapNodePractice.nodeId, nodeIds));
        if (desired.length)
          await tx.insert(schema.roadmapNodePractice).values(desired);
        // Touch the roadmap so the public directory revision (and every
        // cache key built from it) changes. `version` stays: it belongs to
        // the definition seed and editor workflow.
        await tx
          .update(schema.roadmaps)
          .set({ updatedAt: new Date() })
          .where(eq(schema.roadmaps.id, roadmap.id));
        // A later identical transition (rows dropped by a node cascade, then
        // re-added) is a new write: its key carries the earlier write count.
        const [{ value: earlier } = { value: 0 }] = await tx
          .select({ value: count() })
          .from(schema.editorialAuditEvents)
          .where(
            and(
              eq(schema.editorialAuditEvents.aggregate, "roadmap_practice"),
              eq(schema.editorialAuditEvents.entityId, roadmap.id),
            ),
          );
        // Its own aggregate: a "roadmap" audit row without a seed key reads
        // as an editor edit and would block later definition upgrades.
        await tx.insert(schema.editorialAuditEvents).values({
          actorUserId: actorId,
          aggregate: "roadmap_practice",
          entityId: roadmap.id,
          action: "update",
          reason: REASON,
          idempotencyKey: sha256(
            `roadmap-practice:${entry.slug}:${earlier}:${key(current)}->${key(desired)}`,
          ),
          requestHash: sha256(JSON.stringify(entry)),
        });
        report.push({
          slug: entry.slug,
          outcome: "applied",
          steps,
          rows: desired.length,
        });
      }
      if (options.dryRun) throw rollback;
    });
  } catch (error) {
    if (error !== rollback) throw error;
  }
  return { dryRun: Boolean(options.dryRun), roadmaps: report };
}
