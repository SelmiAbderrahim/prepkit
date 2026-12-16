import { z } from "zod";

import {
  type InterviewTranscriptTurn,
  type RubricCriterionResult,
  interviewModel,
  interviewText,
} from "./interview";
import {
  AI_ENGINEERING_DIMENSIONS,
  CORE_DIMENSIONS,
  dimensionScope,
} from "./rubric";

/**
 * Weakness-loop drills (prompt 67 Phase 2). Browser-safe and shared with the
 * server: the schedule, the grade a browser sends back, and the small pure
 * helpers both sides need. Drill text is a template filled with stored parts;
 * a model only grades an answer.
 */

/** Spacing in UTC days after each passing grade. */
export const DRILL_INTERVALS = [1, 3, 7, 14, 30] as const;
/** A drill passed at this step retires. */
export const DRILL_LAST_STEP = DRILL_INTERVALS.length;
/** A drill is sized for about five minutes. */
export const DRILL_MINUTES = 5;
/** A report score at or below this makes a drill. */
export const DRILL_WEAK_SCORE = 2;
/** A dimension is weak when its recent assessed scores average this or less. */
export const WEAK_AVERAGE = 2.5;
/** Assessed scores a dimension needs before it may be called weak. */
export const WEAK_MIN_SCORES = 3;
/** Topic drills added at once from the AI-engineering bank. */
export const TOPIC_DRILL_BATCH = 5;
/** The question modes whose topics feed topic drills. */
export const TOPIC_DRILL_MODE = "genai";

export const DRILL_ORIGINS = ["report", "topic"] as const;
export type DrillOrigin = (typeof DRILL_ORIGINS)[number];
export const DRILL_STATES = ["open", "retired"] as const;
export type DrillState = (typeof DRILL_STATES)[number];
export const DRILL_ATTEMPT_STATUSES = [
  "pending",
  "assessed",
  "not_assessed",
] as const;
export type DrillAttemptStatus = (typeof DRILL_ATTEMPT_STATUSES)[number];

/** Dimensions a drill may target: the core four and the AI-engineering set. */
export const DRILL_DIMENSIONS = [
  ...CORE_DIMENSIONS,
  ...AI_ENGINEERING_DIMENSIONS,
] as const;
export type DrillDimension = (typeof DRILL_DIMENSIONS)[number];
export function isDrillDimension(key: string): key is DrillDimension {
  return (DRILL_DIMENSIONS as readonly string[]).includes(key);
}

// ── Days (UTC) ─────────────────────────────────────────────────────────────

const DAY = /^\d{4}-\d{2}-\d{2}$/;
export function utcDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}
export function addDays(day: string, days: number): string {
  if (!DAY.test(day)) throw new Error("drillDay");
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return utcDay(date);
}
export function daysBetween(from: string, to: string): number {
  return Math.round(
    (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) /
      86_400_000,
  );
}

// ── Scheduler ──────────────────────────────────────────────────────────────

export type DrillOutcome =
  | { status: "assessed"; score: number }
  | { status: "not_assessed" };
export type DrillSchedule = { step: number; dueDay: string; state: DrillState };

/**
 * Bring a due day forward so the drill comes due before the interview.
 * `earliest` is the first day it may fall on: tomorrow after an attempt,
 * today when reading the queue. An interview today or in the past changes
 * nothing; one tomorrow leaves no day before it, so the drill keeps
 * `earliest`.
 */
export function compressDue(
  dueDay: string,
  window: { today: string; earliest: string; interviewDay: string | null },
): string {
  const { today, earliest, interviewDay } = window;
  if (!interviewDay || interviewDay <= today || dueDay < interviewDay)
    return dueDay;
  const dayBefore = addDays(interviewDay, -1);
  return dayBefore > earliest ? dayBefore : earliest;
}

/**
 * The schedule after one graded attempt (W.4). `step` counts the passing
 * grades since the last miss: a new drill is at step 0 and due on the day it
 * is made. A score of 3 or 4 at step `s` makes it due `DRILL_INTERVALS[s]`
 * days later, and a pass at the last step retires it. A score of 2 or less
 * returns it to the one-day interval (step 1, due tomorrow). A not-assessed
 * grade keeps the step and makes it due tomorrow. With an interview date the
 * next due day is brought forward to come before it.
 */
export function nextDrillSchedule(
  current: { step: number },
  outcome: DrillOutcome,
  today: string,
  interviewDay: string | null = null,
): DrillSchedule {
  const tomorrow = addDays(today, 1);
  const step = Math.min(Math.max(Math.trunc(current.step), 0), DRILL_LAST_STEP);
  let next: DrillSchedule;
  if (outcome.status === "not_assessed")
    next = { step, dueDay: tomorrow, state: "open" };
  else if (outcome.score <= DRILL_WEAK_SCORE)
    next = { step: 1, dueDay: tomorrow, state: "open" };
  else if (step >= DRILL_LAST_STEP)
    return { step: DRILL_LAST_STEP, dueDay: today, state: "retired" };
  else
    next = {
      step: step + 1,
      dueDay: addDays(today, DRILL_INTERVALS[step] ?? 1),
      state: "open",
    };
  return {
    ...next,
    dueDay: compressDue(next.dueDay, {
      today,
      earliest: tomorrow,
      interviewDay,
    }),
  };
}

/** The day an open drill counts as due when reading the queue. */
export function effectiveDueDay(
  dueDay: string,
  today: string,
  interviewDay: string | null,
): string {
  return compressDue(dueDay, { today, earliest: today, interviewDay });
}

/**
 * Due drills, oldest due first, at most `cap`. Drills already attempted
 * today are not due again today.
 */
export function dueQueue<
  T extends {
    dueDay: string;
    state: DrillState;
    createdAt: string;
    attemptedToday?: boolean;
  },
>(drills: T[], today: string, interviewDay: string | null, cap: number): T[] {
  return drills
    .filter(
      (drill) =>
        drill.state === "open" &&
        !drill.attemptedToday &&
        effectiveDueDay(drill.dueDay, today, interviewDay) <= today,
    )
    .sort(
      (a, b) =>
        effectiveDueDay(a.dueDay, today, interviewDay).localeCompare(
          effectiveDueDay(b.dueDay, today, interviewDay),
        ) || a.createdAt.localeCompare(b.createdAt),
    )
    .slice(0, Math.max(cap, 0));
}

// ── Drill creation from a report (W.3) ─────────────────────────────────────

export type WeakDimension = {
  dimension: DrillDimension;
  score: number;
  /** The first evidence quote, from the member's own answer. */
  excerpt: string;
  turnId: string;
  tips: string[];
};

/**
 * Dimensions an accepted report scored 2 or lower, with the quote and tips
 * behind each. Job-scoped and AI-round dimensions do not make drills: they
 * belong to one job or round and stay out of cross-session trends.
 */
export function weakDimensions(
  dimensions: Record<string, RubricCriterionResult>,
): WeakDimension[] {
  return Object.entries(dimensions).flatMap(([key, item]) => {
    if (
      !isDrillDimension(key) ||
      dimensionScope(key) === "job" ||
      item.status !== "assessed" ||
      item.score > DRILL_WEAK_SCORE
    )
      return [];
    const first = item.evidence[0];
    if (!first) return [];
    return [
      {
        dimension: key,
        score: item.score,
        excerpt: first.excerpt,
        turnId: first.turnId,
        tips: item.tips.slice(0, 3),
      },
    ];
  });
}

/**
 * The interviewer turn a quoted answer replied to: the last assistant turn
 * before the member turn that holds the quote.
 */
export function questionBefore(
  turns: InterviewTranscriptTurn[],
  turnId: string,
): string | null {
  const index = turns.findIndex((turn) => turn.id === turnId);
  for (let i = index - 1; i >= 0; i--) {
    const turn = turns[i];
    if (turn?.role === "assistant") return turn.content;
  }
  return null;
}

// ── Drill text (W.3) ───────────────────────────────────────────────────────

/**
 * The template a drill's text is assembled from, with its stored values.
 * The caller localizes the key and the dimension and topic names; nothing
 * here is written by a model.
 */
export type DrillIntro =
  | {
      key: "fromReport";
      values: { date: string; score: number; dimension: string };
    }
  | { key: "fromTopic"; values: { topic: string; dimension: string } };
export function drillIntro(drill: {
  origin: DrillOrigin;
  dimension: string;
  sourceScore: number | null;
  topicId: string | null;
  createdAt: string;
}): DrillIntro {
  return drill.origin === "report" && drill.sourceScore !== null
    ? {
        key: "fromReport",
        values: {
          date: drill.createdAt,
          score: drill.sourceScore,
          dimension: drill.dimension,
        },
      }
    : {
        key: "fromTopic",
        values: { topic: drill.topicId ?? "", dimension: drill.dimension },
      };
}

// ── Grading (W.5) ──────────────────────────────────────────────────────────

const gradeText = interviewText.pipe(z.string().max(600));
const excerpt = interviewText.pipe(z.string().max(800));

/** What the browser's grader returns for one drill answer. */
export const drillGrade = z.discriminatedUnion("status", [
  z
    .object({
      status: z.literal("assessed"),
      score: z.number().int().min(1).max(4),
      evidence: z.array(excerpt).min(1).max(3),
      tips: z.array(gradeText).min(1).max(3),
      feedback: gradeText,
    })
    .strict(),
  z
    .object({
      status: z.literal("not_assessed"),
      score: z.null(),
      evidence: z.tuple([]),
      tips: z.array(gradeText).max(3),
      feedback: gradeText,
    })
    .strict(),
]);
export type DrillGrade = z.infer<typeof drillGrade>;

/** Quotes a grade gives that are not exact substrings of the answer. */
export function unfoundDrillQuotes(
  grade: DrillGrade,
  answer: string,
): string[] {
  return grade.evidence.filter((quote) => !answer.includes(quote));
}

/** A grade as a rubric criterion tied to the member turn that holds it. */
export function gradeCriterion(
  grade: DrillGrade,
  turnId: string,
): RubricCriterionResult {
  return grade.status === "assessed"
    ? {
        status: "assessed",
        score: grade.score,
        evidence: grade.evidence.map((quote) => ({ turnId, excerpt: quote })),
        tips: grade.tips,
      }
    : { status: "not_assessed", score: null, evidence: [], tips: grade.tips };
}

// ── Procedure inputs ───────────────────────────────────────────────────────

export const drillReference = z.object({ drillId: z.string().uuid() }).strict();
export const drillStart = drillReference
  .extend({
    requestId: z.string().uuid(),
    model: interviewModel,
  })
  .strict();
export const drillSubmit = z
  .object({
    sessionId: z.string().uuid(),
    grade: drillGrade,
    promptVersion: z.string().regex(/^drill-grade@\d+$/),
  })
  .strict();
export const topicDrillAdd = z
  .object({ topicId: z.string().regex(/^[a-z0-9][a-z0-9-]{0,79}$/) })
  .strict();
