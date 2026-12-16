import "server-only";

import type {
  InterviewSessionKind,
  InterviewSettings,
  RubricCriterionResult,
} from "@/lib/prepkit/interview";
import {
  type InterviewReport,
  RUBRIC_CRITERIA,
  interviewReport,
} from "@/lib/prepkit/interview";
import type {
  PlannedQuestion,
  QuestionPlan,
} from "@/lib/prepkit/question-plan";
import { dimensionScope } from "@/lib/prepkit/rubric";
import type { db as defaultDb } from "@/server/db/client";
import {
  interviewReports,
  interviewSessions,
  rubricScores,
} from "@/server/db/schema";
import { and, asc, eq, gt, notExists } from "drizzle-orm";

type Database = typeof defaultDb;
type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];

/** The planned question a dimension's score is about, when that is clear. */
export function plannedQuestionFor(
  plan: QuestionPlan | null | undefined,
  dimension: string,
): PlannedQuestion | null {
  if (!plan) return null;
  if (plan.items.length === 1) return plan.items[0] ?? null;
  const matching = plan.items.filter((item) => item.dimension === dimension);
  return matching.length === 1 ? (matching[0] ?? null) : null;
}

/** The topic every planned question shares, else null. */
function sharedTopic(plan: QuestionPlan | null | undefined): string | null {
  const topics = new Set(plan?.items.map((item) => item.source.topicId) ?? []);
  return topics.size === 1 ? ([...topics][0] ?? null) : null;
}

export function questionReference(item: PlannedQuestion | null): string | null {
  if (!item) return null;
  return item.source.id
    ? `${item.source.kind}:${item.source.id}`
    : item.source.kind;
}

/** All graded dimensions of a report, core first. */
export function reportDimensions(
  report: InterviewReport,
): Record<string, RubricCriterionResult> {
  return {
    ...Object.fromEntries(RUBRIC_CRITERIA.map((key) => [key, report[key]])),
    ...(report.extensions ?? {}),
  };
}

export type ScoredSession = {
  id: string;
  userId: string;
  kind: InterviewSessionKind;
  mode: InterviewSettings["mode"];
  questionPlan?: QuestionPlan | null;
};

/**
 * Write the rubric history of one accepted, evidence-checked grade. One row
 * per session and dimension: a replay writes nothing. Returns how many rows
 * were new, for the backfill report.
 */
export async function recordRubricScores(
  tx: Tx | Database,
  input: {
    session: ScoredSession;
    rubricVersion: number;
    dimensions: Record<string, RubricCriterionResult>;
    gradedAt?: Date;
  },
): Promise<number> {
  const { session, dimensions } = input;
  const keys = Object.keys(dimensions);
  if (!keys.length) return 0;
  const rows = await tx
    .insert(rubricScores)
    .values(
      keys.map((dimension) => {
        const item = dimensions[dimension] as RubricCriterionResult;
        const question = plannedQuestionFor(session.questionPlan, dimension);
        return {
          userId: session.userId,
          sessionId: session.id,
          kind: session.kind,
          mode: session.mode,
          rubricVersion: input.rubricVersion,
          dimension,
          scope: dimensionScope(dimension),
          status: item.status,
          score: item.score,
          evidence: item.evidence,
          questionRef: questionReference(question),
          topicId:
            question?.source.topicId ?? sharedTopic(session.questionPlan),
          ...(input.gradedAt ? { gradedAt: input.gradedAt } : {}),
        };
      }),
    )
    .onConflictDoNothing({
      target: [rubricScores.sessionId, rubricScores.dimension],
    })
    .returning({ id: rubricScores.id });
  return rows.length;
}

export type BackfillResult = {
  dryRun: boolean;
  /** Reports that had no rubric history when the run reached them. */
  reports: number;
  /** Rows written, or that would be written in a dry run. */
  rows: number;
  /** Reports whose stored shape no longer validates; left untouched. */
  malformed: number;
};

/**
 * Build rubric history for reports accepted before it existed (F0.10). It
 * reads stored reports only, never re-grades, and skips any report that
 * already has rows, so running it again changes nothing. Counts are the only
 * output: no id, score or quote leaves this function.
 */
export async function backfillRubricScores(
  db: Database,
  opts: { dryRun: boolean; batch?: number },
): Promise<BackfillResult> {
  const batch = opts.batch ?? 200;
  const result: BackfillResult = {
    dryRun: opts.dryRun,
    reports: 0,
    rows: 0,
    malformed: 0,
  };
  let after: string | null = null;
  for (;;) {
    const rows: Array<{
      session: typeof interviewSessions.$inferSelect;
      report: typeof interviewReports.$inferSelect;
    }> = await db
      .select({ session: interviewSessions, report: interviewReports })
      .from(interviewReports)
      .innerJoin(
        interviewSessions,
        eq(interviewSessions.id, interviewReports.sessionId),
      )
      .where(
        and(
          notExists(
            db
              .select({ id: rubricScores.id })
              .from(rubricScores)
              .where(eq(rubricScores.sessionId, interviewReports.sessionId)),
          ),
          after ? gt(interviewReports.sessionId, after) : undefined,
        ),
      )
      .orderBy(asc(interviewReports.sessionId))
      .limit(batch);
    for (const { session, report } of rows) {
      after = report.sessionId;
      const parsed = interviewReport.safeParse(report.report);
      if (!parsed.success) {
        result.malformed++;
        continue;
      }
      result.reports++;
      const dimensions = reportDimensions(parsed.data);
      result.rows += opts.dryRun
        ? Object.keys(dimensions).length
        : await recordRubricScores(db, {
            session,
            rubricVersion: report.rubricVersion,
            dimensions,
            gradedAt: report.createdAt,
          });
    }
    if (rows.length < batch) return result;
  }
}
