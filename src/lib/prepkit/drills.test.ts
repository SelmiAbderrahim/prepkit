import { describe, expect, it } from "vitest";

import {
  DRILL_INTERVALS,
  DRILL_LAST_STEP,
  addDays,
  compressDue,
  drillGrade,
  drillIntro,
  dueQueue,
  effectiveDueDay,
  gradeCriterion,
  nextDrillSchedule,
  questionBefore,
  unfoundDrillQuotes,
  weakDimensions,
} from "./drills";

const today = "2026-12-13";

describe("drill scheduler", () => {
  it("walks every passing interval and retires after the last", () => {
    let step = 0;
    let day = today;
    const dues: string[] = [];
    for (const interval of DRILL_INTERVALS) {
      const next = nextDrillSchedule(
        { step },
        { status: "assessed", score: 3 },
        day,
      );
      expect(next).toEqual({
        step: step + 1,
        dueDay: addDays(day, interval),
        state: "open",
      });
      step = next.step;
      day = next.dueDay;
      dues.push(day);
    }
    expect(dues).toEqual([
      "2026-12-14",
      "2026-12-17",
      "2026-12-24",
      "2027-01-07",
      "2027-02-06",
    ]);
    expect(
      nextDrillSchedule({ step }, { status: "assessed", score: 4 }, day),
    ).toEqual({ step: DRILL_LAST_STEP, dueDay: day, state: "retired" });
  });

  it("returns a score of 2 or less to the one-day interval", () => {
    for (const score of [1, 2])
      for (const step of [0, 3, DRILL_LAST_STEP])
        expect(
          nextDrillSchedule({ step }, { status: "assessed", score }, today),
        ).toEqual({ step: 1, dueDay: "2026-12-14", state: "open" });
  });

  it("keeps the interval and comes back tomorrow when not assessed", () => {
    expect(
      nextDrillSchedule({ step: 3 }, { status: "not_assessed" }, today),
    ).toEqual({ step: 3, dueDay: "2026-12-14", state: "open" });
  });

  it("clamps a stored step outside the range", () => {
    expect(
      nextDrillSchedule({ step: -4 }, { status: "assessed", score: 3 }, today)
        .step,
    ).toBe(1);
    expect(
      nextDrillSchedule({ step: 99 }, { status: "assessed", score: 3 }, today)
        .state,
    ).toBe("retired");
  });

  it("brings the next due day before an interview", () => {
    // A 14-day interval would fall after an interview in five days.
    expect(
      nextDrillSchedule(
        { step: 3 },
        { status: "assessed", score: 3 },
        today,
        "2026-12-18",
      ),
    ).toEqual({ step: 4, dueDay: "2026-12-17", state: "open" });
    // Already before the interview: unchanged.
    expect(
      nextDrillSchedule(
        { step: 0 },
        { status: "assessed", score: 3 },
        today,
        "2026-12-18",
      ).dueDay,
    ).toBe("2026-12-14");
    // Interview tomorrow: no day before it is left, so tomorrow.
    expect(
      nextDrillSchedule(
        { step: 2 },
        { status: "assessed", score: 4 },
        today,
        "2026-12-14",
      ).dueDay,
    ).toBe("2026-12-14");
    // Interview today or past: no change.
    for (const past of [today, "2026-12-01"])
      expect(
        nextDrillSchedule(
          { step: 2 },
          { status: "assessed", score: 4 },
          today,
          past,
        ).dueDay,
      ).toBe("2026-12-20");
  });

  it("compresses at read time without moving anything earlier than today", () => {
    expect(effectiveDueDay("2027-01-30", today, "2026-12-20")).toBe(
      "2026-12-19",
    );
    expect(effectiveDueDay("2027-01-30", today, "2026-12-14")).toBe(today);
    expect(effectiveDueDay("2026-12-15", today, null)).toBe("2026-12-15");
    expect(
      compressDue("2026-12-10", {
        today,
        earliest: today,
        interviewDay: "2026-12-20",
      }),
    ).toBe("2026-12-10");
  });

  it("crosses month and year ends in UTC", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
    expect(() => addDays("13/12/2026", 1)).toThrow();
  });
});

describe("due queue", () => {
  const drill = (id: string, dueDay: string, extra = {}) => ({
    id,
    dueDay,
    state: "open" as const,
    createdAt: `2026-12-0${id}T00:00:00Z`,
    ...extra,
  });
  it("lists open drills due by today, oldest due first, up to the cap", () => {
    const drills = [
      drill("1", "2026-12-13"),
      drill("2", "2026-12-10"),
      drill("3", "2026-12-14"),
      drill("4", "2026-12-12", { state: "retired" as const }),
      drill("5", "2026-12-11", { attemptedToday: true }),
      drill("6", "2026-12-10"),
    ];
    expect(dueQueue(drills, today, null, 5).map((d) => d.id)).toEqual([
      "2",
      "6",
      "1",
    ]);
    expect(dueQueue(drills, today, null, 1).map((d) => d.id)).toEqual(["2"]);
    // With an interview the day after tomorrow, tomorrow's drill is due now.
    expect(dueQueue(drills, today, "2026-12-14", 5).map((d) => d.id)).toContain(
      "3",
    );
  });
});

describe("drill creation and grading", () => {
  const turns = [
    { id: "a1", role: "assistant" as const, content: "How would you cache?" },
    { id: "u1", role: "user" as const, content: "I would add Redis in front." },
    { id: "a2", role: "assistant" as const, content: "And invalidation?" },
    { id: "u2", role: "user" as const, content: "Not sure, TTL maybe." },
  ];

  it("makes one drill per drillable dimension scored 2 or less", () => {
    const weak = weakDimensions({
      correctness: {
        status: "assessed",
        score: 2,
        evidence: [{ turnId: "u2", excerpt: "TTL maybe" }],
        tips: ["Name the invalidation strategy."],
      },
      communication: {
        status: "assessed",
        score: 3,
        evidence: [{ turnId: "u1", excerpt: "Redis" }],
        tips: ["ok"],
      },
      tradeoffs: {
        status: "not_assessed",
        score: null,
        evidence: [],
        tips: [],
      },
      cost_latency: {
        status: "assessed",
        score: 1,
        evidence: [{ turnId: "u1", excerpt: "add Redis" }],
        tips: ["Estimate the hit rate."],
      },
      job_1: {
        status: "assessed",
        score: 1,
        evidence: [{ turnId: "u1", excerpt: "Redis" }],
        tips: ["x"],
      },
      problem_framing: {
        status: "assessed",
        score: 1,
        evidence: [{ turnId: "u1", excerpt: "Redis" }],
        tips: ["x"],
      },
    });
    expect(weak.map((item) => item.dimension)).toEqual([
      "correctness",
      "cost_latency",
    ]);
    expect(weak[0]).toMatchObject({ excerpt: "TTL maybe", turnId: "u2" });
    expect(questionBefore(turns, "u2")).toBe("And invalidation?");
    expect(questionBefore(turns, "missing")).toBeNull();
  });

  it("accepts only grades with exact quotes from the answer", () => {
    const answer = "I would use a write-through cache and a short TTL.";
    const grade = drillGrade.parse({
      status: "assessed",
      score: 3,
      evidence: ["write-through cache", "long TTL"],
      tips: ["Say how stale reads are handled."],
      feedback: "Better: you named a strategy.",
    });
    expect(unfoundDrillQuotes(grade, answer)).toEqual(["long TTL"]);
    expect(gradeCriterion(grade, "t1")).toEqual({
      status: "assessed",
      score: 3,
      evidence: [
        { turnId: "t1", excerpt: "write-through cache" },
        { turnId: "t1", excerpt: "long TTL" },
      ],
      tips: ["Say how stale reads are handled."],
    });
    expect(
      drillGrade.safeParse({
        status: "assessed",
        score: 3,
        evidence: [],
        tips: ["x"],
        feedback: "y",
      }).success,
    ).toBe(false);
    expect(
      drillGrade.safeParse({
        status: "not_assessed",
        score: null,
        evidence: [],
        tips: [],
        feedback: "Too short to grade.",
      }).success,
    ).toBe(true);
  });
});

describe("drill template assembly (W.3)", () => {
  it("fills the report template from stored values only", () => {
    expect(
      drillIntro({
        origin: "report",
        dimension: "tradeoffs",
        sourceScore: 2,
        topicId: "rag",
        createdAt: "2026-12-13T10:00:00.000Z",
      }),
    ).toEqual({
      key: "fromReport",
      values: {
        date: "2026-12-13T10:00:00.000Z",
        score: 2,
        dimension: "tradeoffs",
      },
    });
  });
  it("uses the topic template for a topic drill", () => {
    expect(
      drillIntro({
        origin: "topic",
        dimension: "correctness",
        sourceScore: null,
        topicId: "rag",
        createdAt: "2026-12-13T10:00:00.000Z",
      }),
    ).toEqual({
      key: "fromTopic",
      values: { topic: "rag", dimension: "correctness" },
    });
  });
});
