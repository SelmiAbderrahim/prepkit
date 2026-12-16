/**
 * Practice history and rubric trends (prompt 61 P2.11). Browser-safe data
 * and pure functions; the server scopes every read to the session member.
 */
import { z } from "zod";

import { INTERVIEW_MODES, RUBRIC_CRITERIA } from "./interview";

/**
 * Every stored report uses the four-criterion rubric in
 * `src/lib/prepkit/interview.ts`. Reports carry no version field, so all
 * current reports are version 1. Trends compare reports only within one
 * mode and one rubric version; a future rubric change bumps this constant
 * and starts a new trend rather than mixing scales.
 */
export const INTERVIEW_RUBRIC_VERSION = 1;
export const INTERVIEW_HISTORY_PAGE_SIZE = 20;
export const INTERVIEW_HISTORY_MAX_PAGE_SIZE = 50;
/** Trends read at most this many of the newest accepted reports. */
export const INTERVIEW_TREND_REPORT_LIMIT = 200;

export const interviewHistoryInput = z
  .object({
    cursor: z.string().min(1).max(200).optional(),
    limit: z
      .number()
      .int()
      .min(1)
      .max(INTERVIEW_HISTORY_MAX_PAGE_SIZE)
      .default(INTERVIEW_HISTORY_PAGE_SIZE),
  })
  .strict();

export type RubricCriterion = (typeof RUBRIC_CRITERIA)[number];
export type TrendScores = Record<RubricCriterion, number | null>;
export type TrendPoint = {
  sessionId: string;
  date: string;
  scores: TrendScores;
};
export type TrendGroup = {
  mode: (typeof INTERVIEW_MODES)[number];
  rubricVersion: number;
  points: TrendPoint[];
};

/**
 * Group accepted reports (oldest first) by mode and rubric version, in the
 * fixed mode order. A criterion without evidence stays `null`, a gap, and is
 * never turned into a zero.
 */
export function groupInterviewTrends(
  rows: Array<{
    sessionId: string;
    mode: string;
    date: string;
    report: unknown;
  }>,
): TrendGroup[] {
  const groups = new Map<string, TrendGroup>();
  for (const row of rows) {
    const mode = INTERVIEW_MODES.find((item) => item === row.mode);
    if (!mode) continue;
    const report = (row.report ?? {}) as Record<
      string,
      { status?: unknown; score?: unknown } | undefined
    >;
    const scores = Object.fromEntries(
      RUBRIC_CRITERIA.map((key) => {
        const item = report[key];
        const score =
          item?.status === "assessed" &&
          typeof item.score === "number" &&
          Number.isInteger(item.score) &&
          item.score >= 1 &&
          item.score <= 4
            ? item.score
            : null;
        return [key, score];
      }),
    ) as TrendScores;
    const key = `${mode}:${INTERVIEW_RUBRIC_VERSION}`;
    const group = groups.get(key) ?? {
      mode,
      rubricVersion: INTERVIEW_RUBRIC_VERSION,
      points: [],
    };
    group.points.push({ sessionId: row.sessionId, date: row.date, scores });
    groups.set(key, group);
  }
  return INTERVIEW_MODES.flatMap((mode) => {
    const group = groups.get(`${mode}:${INTERVIEW_RUBRIC_VERSION}`);
    return group ? [group] : [];
  });
}

/** Mean of the assessed scores only; `null` when none were assessed. */
export function assessedAverage(values: Array<number | null>): number | null {
  const assessed = values.filter((value): value is number => value !== null);
  if (!assessed.length) return null;
  return (
    Math.round(
      (assessed.reduce((sum, value) => sum + value, 0) / assessed.length) * 10,
    ) / 10
  );
}
