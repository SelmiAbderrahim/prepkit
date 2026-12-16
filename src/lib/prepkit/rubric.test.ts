import { describe, expect, it } from "vitest";

import {
  validateDimensionEvidence,
  validateInterviewEvidence,
} from "./interview";
import {
  type QuestionPlan,
  questionPlan,
  restatesPlannedQuestion,
} from "./question-plan";
import {
  AI_ROUND_DIMENSIONS,
  CORE_DIMENSIONS,
  DIMENSION_DEFINITIONS,
  RUBRIC_EXTENSIONS,
  type RubricRef,
  dimensionDefinition,
  dimensionScope,
  extraDimensionKeys,
  rubricRef,
} from "./rubric";

const TURN = "11111111-1111-4111-8111-111111111111";
const turns = [
  { id: TURN, role: "user" as const, content: "I measure recall at 5 first." },
  {
    id: "22222222-2222-4222-8222-222222222222",
    role: "assistant" as const,
    content: "What about latency?",
  },
];
const none = { status: "not_assessed", score: null, evidence: [], tips: [] };
const scored = (excerpt: string, turnId = TURN) => ({
  status: "assessed",
  score: 3,
  evidence: [{ turnId, excerpt }],
  tips: ["Add a baseline."],
});
const job = {
  key: "job_1" as const,
  name: "Search quality",
  description: "Improves ranking with evidence.",
  levels: ["a", "b", "c", "d"] as [string, string, string, string],
};
const rubric: RubricRef = {
  version: 2,
  extensions: ["ai_engineering"],
  job: [job],
};
const core = {
  correctness: none,
  communication: none,
  tradeoffs: none,
  ai_fluency: none,
  notAssessed: [...CORE_DIMENSIONS],
};

describe("rubric registry", () => {
  it("defines four levels for every dimension beyond the core four", () => {
    const keys = [
      ...Object.values(RUBRIC_EXTENSIONS).flat(),
      ...AI_ROUND_DIMENSIONS,
    ];
    expect(Object.keys(DIMENSION_DEFINITIONS).sort()).toEqual([...keys].sort());
    for (const key of keys)
      expect(dimensionDefinition(key)?.levels).toHaveLength(4);
    expect(dimensionDefinition("job_1", [job])?.description).toBe(
      job.description,
    );
    expect(dimensionDefinition("nope")).toBeNull();
    // Every key is distinct, so one history table can hold all scopes.
    expect(new Set([...CORE_DIMENSIONS, ...keys]).size).toBe(
      CORE_DIMENSIONS.length + keys.length,
    );
  });

  it("maps scopes and bounds the job set", () => {
    expect(dimensionScope("tradeoffs")).toBe("core");
    expect(dimensionScope("cost_latency")).toBe("extension");
    expect(dimensionScope("verification")).toBe("round");
    expect(dimensionScope("job_2")).toBe("job");
    expect(extraDimensionKeys(rubric)).toEqual([
      "evaluation_thinking",
      "cost_latency",
      "job_1",
    ]);
    expect(rubricRef.safeParse(rubric).success).toBe(true);
    for (const bad of [
      { ...rubric, version: 1 },
      { ...rubric, extensions: ["ai_engineering", "ai_engineering"] },
      { ...rubric, job: [job, job] },
      { ...rubric, job: [{ ...job, key: "job_4" }] },
      { ...rubric, job: [{ ...job, levels: ["a", "b", "c"] }] },
    ])
      expect(rubricRef.safeParse(bad).success).toBe(false);
  });
});

describe("evidence rules beyond the core", () => {
  it("keeps verified quotes and drops tampered ones for every scope", () => {
    const report = validateInterviewEvidence(
      {
        ...core,
        extensions: {
          evaluation_thinking: scored("measure recall at 5"),
          cost_latency: scored("I never said this"),
          job_1: scored("What about latency?", turns[1]?.id),
        },
      },
      turns,
      rubric,
    );
    expect(report.extensions?.evaluation_thinking?.status).toBe("assessed");
    expect(report.extensions?.cost_latency).toEqual(none);
    expect(report.extensions?.job_1).toEqual(none);
  });

  it("fills a missing dimension and rejects an unknown or unexpected one", () => {
    const filled = validateInterviewEvidence(core, turns, rubric);
    expect(Object.keys(filled.extensions ?? {})).toEqual(
      extraDimensionKeys(rubric),
    );
    expect(() =>
      validateInterviewEvidence(
        { ...core, extensions: { invented: none } },
        turns,
        rubric,
      ),
    ).toThrow();
    // A core-only session never accepts extension scores.
    expect(() =>
      validateInterviewEvidence({ ...core, extensions: {} }, turns),
    ).toThrow();
    expect(validateInterviewEvidence(core, turns)).not.toHaveProperty(
      "extensions",
    );
  });

  it("grades a single named dimension for a drill", () => {
    expect(
      validateDimensionEvidence(
        { tradeoffs: scored("I measure recall at 5 first.") },
        turns,
        ["tradeoffs"],
      ).tradeoffs?.score,
    ).toBe(3);
    expect(validateDimensionEvidence({}, turns, ["tradeoffs"])).toEqual({
      tradeoffs: none,
    });
    expect(() =>
      validateDimensionEvidence({ correctness: none }, turns, ["tradeoffs"]),
    ).toThrow();
  });
});

describe("planned question exemption", () => {
  const plan = (text: string): QuestionPlan =>
    questionPlan.parse({
      version: 1,
      items: [
        {
          id: "q1",
          text,
          followUps: [],
          dimension: null,
          source: { kind: "generated", id: null, topicId: null },
        },
      ],
    });
  const question =
    "How would you debug a retrieval pipeline that returns the wrong document?";

  it("recognizes a restated question, with or without extra words", () => {
    for (const reply of [
      question,
      `Thanks. Next: ${question.toUpperCase()}`,
      "Let's start. How would you go about it: debug a retrieval pipeline that returns the wrong document",
    ])
      expect(restatesPlannedQuestion(reply, plan(question))).toBe(true);
  });

  it("still checks every other reply", () => {
    for (const reply of [
      "What is a hash map?",
      "How would you test a payment retry?",
      "",
    ])
      expect(restatesPlannedQuestion(reply, plan(question))).toBe(false);
    expect(restatesPlannedQuestion(question, null)).toBe(false);
    // Short questions match only as a whole.
    expect(
      restatesPlannedQuestion("Why use a cache here?", plan("Why cache?")),
    ).toBe(false);
  });

  it("works for scripts without spaces", () => {
    const zh = "检索流程返回了错误的文档，你会如何调试？";
    expect(
      restatesPlannedQuestion(`好的，下一题：${zh}请详细说明。`, plan(zh)),
    ).toBe(true);
    expect(restatesPlannedQuestion("什么是哈希表？", plan(zh))).toBe(false);
  });

  it("refuses oversized, duplicate and secret-shaped plans", () => {
    const item = plan(question).items[0];
    expect(questionPlan.safeParse({ version: 1, items: [] }).success).toBe(
      false,
    );
    expect(
      questionPlan.safeParse({ version: 1, items: [item, item] }).success,
    ).toBe(false);
    expect(
      questionPlan.safeParse({
        version: 1,
        items: [{ ...item, text: `use sk-${"a".repeat(24)}` }],
      }).success,
    ).toBe(false);
  });
});
