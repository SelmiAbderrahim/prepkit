import { WEAK_AVERAGE, WEAK_MIN_SCORES, daysBetween } from "./drills";
import type { InterviewSessionKind } from "./interview";
import {
  AI_ENGINEERING_DIMENSIONS,
  AI_ROUND_DIMENSIONS,
  CORE_DIMENSIONS,
  type RubricScope,
} from "./rubric";

/**
 * The skill profile (prompt 67 W.1): per-dimension trends from rubric
 * history, with the member's own quotes behind the lowest scores. Pure and
 * browser-safe; the server reads the rows for the session member.
 */

export type RubricHistoryRow = {
  sessionId: string;
  kind: InterviewSessionKind;
  dimension: string;
  scope: RubricScope;
  status: "assessed" | "not_assessed";
  score: number | null;
  evidence: Array<{ turnId: string; excerpt: string }>;
  topicId: string | null;
  /** ISO time. */
  gradedAt: string;
};

export type ProfilePoint = {
  sessionId: string;
  kind: InterviewSessionKind;
  /** ISO time. */
  date: string;
  /** Null when the grade had no evidence for this dimension. */
  score: number | null;
};
export type LowQuote = {
  sessionId: string;
  date: string;
  score: number;
  excerpt: string;
};
export type DimensionState = "not_enough" | "weak" | "steady";
export type DimensionProfile = {
  dimension: string;
  points: ProfilePoint[];
  assessed: number;
  /** Mean of the last three assessed scores, one decimal. */
  recent: number | null;
  state: DimensionState;
  /** Up to two quotes behind the lowest assessed scores, lowest first. */
  lowest: LowQuote[];
  /** Days between the first and last assessed score. */
  spanDays: number;
};
export type TopicProfile = {
  topicId: string;
  dimensions: Array<{ dimension: string; scores: number[] }>;
};
export type SkillProfile = {
  /** Graded sessions the profile reads. */
  sessions: number;
  /** Core and AI-engineering dimensions, in registry order. */
  core: DimensionProfile[];
  /** AI-allowed-round dimensions, a separate group with no roll-up. */
  round: DimensionProfile[];
  topics: TopicProfile[];
  /** The weakest dimension that has enough data, if any is weak. */
  weakest: string | null;
  /** ISO time of the newest full practice interview, or null. */
  lastFullInterview: string | null;
};

const CORE_ORDER: readonly string[] = [
  ...CORE_DIMENSIONS,
  ...AI_ENGINEERING_DIMENSIONS,
];
const ROUND_ORDER: readonly string[] = AI_ROUND_DIMENSIONS;
/** Kinds that are a full practice interview, for the weekly check (W.8). */
const FULL_KINDS: readonly InterviewSessionKind[] = ["mock", "job"];

function mean(values: number[]): number | null {
  if (!values.length) return null;
  return (
    Math.round(
      (values.reduce((sum, value) => sum + value, 0) / values.length) * 10,
    ) / 10
  );
}

function dimensionProfile(
  dimension: string,
  rows: RubricHistoryRow[],
): DimensionProfile {
  const points = rows.map((row) => ({
    sessionId: row.sessionId,
    kind: row.kind,
    date: row.gradedAt,
    score: row.status === "assessed" ? row.score : null,
  }));
  const assessedRows = rows.filter(
    (row) => row.status === "assessed" && row.score !== null,
  );
  const scores = assessedRows.map((row) => row.score as number);
  const recent = mean(scores.slice(-WEAK_MIN_SCORES));
  const state: DimensionState =
    scores.length < WEAK_MIN_SCORES
      ? "not_enough"
      : recent !== null && recent <= WEAK_AVERAGE
        ? "weak"
        : "steady";
  const lowest = assessedRows
    .flatMap((row) => {
      const excerpt = row.evidence[0]?.excerpt;
      return excerpt
        ? [
            {
              sessionId: row.sessionId,
              date: row.gradedAt,
              score: row.score as number,
              excerpt,
            },
          ]
        : [];
    })
    .sort((a, b) => a.score - b.score || b.date.localeCompare(a.date))
    .slice(0, 2);
  const first = assessedRows[0]?.gradedAt;
  const last = assessedRows.at(-1)?.gradedAt;
  return {
    dimension,
    points,
    assessed: scores.length,
    recent,
    state,
    lowest,
    spanDays:
      first && last ? daysBetween(first.slice(0, 10), last.slice(0, 10)) : 0,
  };
}

/**
 * Build the profile from rubric history rows in any order. Job-scoped
 * dimensions belong to one job and are left out.
 */
export function buildSkillProfile(rows: RubricHistoryRow[]): SkillProfile {
  const sorted = [...rows]
    .filter((row) => row.scope !== "job")
    .sort(
      (a, b) =>
        a.gradedAt.localeCompare(b.gradedAt) ||
        a.sessionId.localeCompare(b.sessionId),
    );
  const byDimension = new Map<string, RubricHistoryRow[]>();
  for (const row of sorted)
    byDimension.set(row.dimension, [
      ...(byDimension.get(row.dimension) ?? []),
      row,
    ]);
  const group = (order: readonly string[]) =>
    order.flatMap((dimension) => {
      const list = byDimension.get(dimension);
      return list?.length ? [dimensionProfile(dimension, list)] : [];
    });
  const core = group(CORE_ORDER);
  const round = group(ROUND_ORDER);
  const weakest =
    [...core, ...round]
      .filter((item) => item.state === "weak")
      .sort((a, b) => (a.recent ?? 0) - (b.recent ?? 0))[0]?.dimension ?? null;
  const topics = new Map<string, Map<string, number[]>>();
  for (const row of sorted) {
    if (!row.topicId || row.status !== "assessed" || row.score === null)
      continue;
    const dims = topics.get(row.topicId) ?? new Map<string, number[]>();
    dims.set(row.dimension, [...(dims.get(row.dimension) ?? []), row.score]);
    topics.set(row.topicId, dims);
  }
  const order = [...CORE_ORDER, ...ROUND_ORDER];
  return {
    sessions: new Set(sorted.map((row) => row.sessionId)).size,
    core,
    round,
    topics: [...topics.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([topicId, dims]) => ({
        topicId,
        dimensions: [...dims.entries()]
          .sort(([a], [b]) => order.indexOf(a) - order.indexOf(b))
          .map(([dimension, scores]) => ({ dimension, scores })),
      })),
    weakest,
    lastFullInterview:
      [...sorted].reverse().find((row) => FULL_KINDS.includes(row.kind))
        ?.gradedAt ?? null,
  };
}

/** True when no full interview was graded in the last seven days (W.8). */
export function suggestWeeklyMock(
  profile: Pick<SkillProfile, "lastFullInterview">,
  now: Date,
): boolean {
  if (!profile.lastFullInterview) return true;
  return now.getTime() - Date.parse(profile.lastFullInterview) > 7 * 86_400_000;
}
