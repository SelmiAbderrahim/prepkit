import { describe, expect, it } from "vitest";

import {
  type RubricHistoryRow,
  buildSkillProfile,
  suggestWeeklyMock,
} from "./skill-profile";

let n = 0;
function row(
  session: number,
  dimension: string,
  score: number | null,
  extra: Partial<RubricHistoryRow> = {},
): RubricHistoryRow {
  n++;
  return {
    sessionId: `s${session}`,
    kind: "mock",
    dimension,
    scope: dimension.startsWith("job_")
      ? "job"
      : ["problem_framing", "verification"].includes(dimension)
        ? "round"
        : "core",
    status: score === null ? "not_assessed" : "assessed",
    score,
    evidence:
      score === null ? [] : [{ turnId: `t${n}`, excerpt: `quote ${n}` }],
    topicId: null,
    gradedAt: `2026-11-${String(session).padStart(2, "0")}T10:00:00.000Z`,
    ...extra,
  };
}

describe("skill profile", () => {
  it("calls a dimension weak only with three assessed scores", () => {
    const profile = buildSkillProfile([
      row(1, "tradeoffs", 2),
      row(8, "tradeoffs", 2),
      row(15, "tradeoffs", null),
      row(22, "tradeoffs", 3),
      row(1, "communication", 1),
      row(8, "communication", 1),
    ]);
    const tradeoffs = profile.core.find((d) => d.dimension === "tradeoffs");
    expect(tradeoffs).toMatchObject({
      assessed: 3,
      recent: 2.3,
      state: "weak",
      spanDays: 21,
    });
    // A not-assessed grade is a gap, never a zero.
    expect(tradeoffs?.points.map((p) => p.score)).toEqual([2, 2, null, 3]);
    expect(
      profile.core.find((d) => d.dimension === "communication")?.state,
    ).toBe("not_enough");
    expect(profile.weakest).toBe("tradeoffs");
  });

  it("quotes the lowest scores, lowest first", () => {
    const profile = buildSkillProfile([
      row(1, "correctness", 3),
      row(2, "correctness", 1),
      row(3, "correctness", 2),
    ]);
    const lowest = profile.core[0]?.lowest ?? [];
    expect(lowest.map((q) => q.score)).toEqual([1, 2]);
    expect(lowest[0]?.excerpt).toMatch(/^quote /);
  });

  it("keeps AI-round dimensions in their own group and drops job ones", () => {
    const profile = buildSkillProfile([
      row(1, "ai_fluency", 3),
      row(1, "problem_framing", 2),
      row(1, "job_1", 1),
    ]);
    expect(profile.core.map((d) => d.dimension)).toEqual(["ai_fluency"]);
    expect(profile.round.map((d) => d.dimension)).toEqual(["problem_framing"]);
  });

  it("groups assessed scores by topic", () => {
    const profile = buildSkillProfile([
      row(1, "correctness", 2, { topicId: "rag" }),
      row(2, "correctness", 3, { topicId: "rag" }),
      row(2, "tradeoffs", null, { topicId: "rag" }),
      row(3, "tradeoffs", 4, { topicId: "llm" }),
    ]);
    expect(profile.topics).toEqual([
      { topicId: "llm", dimensions: [{ dimension: "tradeoffs", scores: [4] }] },
      {
        topicId: "rag",
        dimensions: [{ dimension: "correctness", scores: [2, 3] }],
      },
    ]);
  });

  it("suggests a full mock when none was graded this week", () => {
    const drillOnly = buildSkillProfile([
      row(1, "tradeoffs", 2, { kind: "drill" }),
    ]);
    expect(drillOnly.lastFullInterview).toBeNull();
    expect(suggestWeeklyMock(drillOnly, new Date("2026-12-13"))).toBe(true);
    const recent = buildSkillProfile([
      row(10, "tradeoffs", 2, { gradedAt: "2026-12-10T00:00:00.000Z" }),
    ]);
    expect(suggestWeeklyMock(recent, new Date("2026-12-13T00:00:00Z"))).toBe(
      false,
    );
  });
});
