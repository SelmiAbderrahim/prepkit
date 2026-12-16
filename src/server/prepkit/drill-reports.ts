import "server-only";

import { questionBefore, utcDay, weakDimensions } from "@/lib/prepkit/drills";
import {
  type InterviewSettings,
  type InterviewTranscriptTurn,
  type RubricCriterionResult,
  redactInterviewText,
} from "@/lib/prepkit/interview";
import type { db as defaultDb } from "@/server/db/client";
import { drills } from "@/server/db/schema";

import {
  type ScoredSession,
  plannedQuestionFor,
  questionReference,
} from "./rubric-scores";

type Database = typeof defaultDb;
type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];

const TEXT_MAX = 2000;
function clip(value: string): string {
  const text = redactInterviewText(value).trim();
  return text.length > TEXT_MAX ? `${text.slice(0, TEXT_MAX - 1)}…` : text;
}

/**
 * Drill creation from an accepted report (prompt 67 W.3), kept apart from
 * the drill service so the report path does not import it.
 */

/**
 * One drill per dimension an accepted report scored 2 or lower. Runs inside
 * the report transaction; a replayed report makes nothing new. Returns the
 * number of drills made.
 */
export async function createDrillsForReport(
  tx: Tx,
  input: {
    session: ScoredSession & {
      language: InterviewSettings["language"];
    };
    dimensions: Record<string, RubricCriterionResult>;
    turns: InterviewTranscriptTurn[];
    now?: Date;
  },
): Promise<number> {
  const { session } = input;
  if (session.kind !== "mock" && session.kind !== "job") return 0;
  const weak = weakDimensions(input.dimensions);
  if (!weak.length) return 0;
  const today = utcDay(input.now ?? new Date());
  const rows = weak.flatMap((item) => {
    const planned = plannedQuestionFor(session.questionPlan, item.dimension);
    const question =
      questionBefore(input.turns, item.turnId) ?? planned?.text ?? null;
    if (!question) return [];
    return [
      {
        userId: session.userId,
        origin: "report" as const,
        sourceSessionId: session.id,
        dimension: item.dimension,
        mode: session.mode,
        language: session.language,
        questionRef: questionReference(planned),
        topicId: planned?.source.topicId ?? null,
        questionText: clip(question),
        weakExcerpt: clip(item.excerpt),
        sourceScore: item.score,
        tips: item.tips.map(clip),
        dueDay: today,
      },
    ];
  });
  if (!rows.length) return 0;
  const made = await tx
    .insert(drills)
    .values(rows)
    .onConflictDoNothing({
      target: [drills.sourceSessionId, drills.dimension],
    })
    .returning({ id: drills.id });
  return made.length;
}
