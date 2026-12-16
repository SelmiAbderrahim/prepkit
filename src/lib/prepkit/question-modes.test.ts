import { describe, expect, it } from "vitest";

import taxonomy from "./fixtures/taxonomy.json";
import { INTERVIEW_MODES } from "./interview";
import {
  QUESTION_INDEX_MAX_PAGE,
  QUESTION_MODE_BY_TOPIC,
  hasQuestionFilters,
  isQuestionDifficulty,
  isQuestionTopic,
  parseQuestionIndexParams,
  questionCatalogInput,
  questionIndexPath,
  questionModeForTopic,
  questionPracticePath,
  topicsForMode,
} from "./question-modes";
import { TOPIC_IDS } from "./registries";

/**
 * Prompt 61 P2.3, contract "Question to mode": the mode of a question comes
 * only from an explicit topic registry. Every taxonomy topic must be either
 * mapped or explicitly unmapped, so a new topic cannot silently join (or
 * silently miss) a practice mode.
 */
describe("question-to-mode registry", () => {
  it("classifies every taxonomy topic exactly once", () => {
    const topics = taxonomy.topics as string[];
    expect(Object.keys(QUESTION_MODE_BY_TOPIC).sort()).toEqual(
      [...topics].sort(),
    );
    expect(Object.keys(QUESTION_MODE_BY_TOPIC).sort()).toEqual(
      [...TOPIC_IDS].sort(),
    );
    for (const value of Object.values(QUESTION_MODE_BY_TOPIC))
      expect(value === null || INTERVIEW_MODES.includes(value)).toBe(true);
  });

  it("maps the contract topics and leaves guidance topics unmapped", () => {
    expect(topicsForMode("behavioral")).toEqual(["behavioral"]);
    expect(topicsForMode("system_design")).toEqual([
      "system-design",
      "databases",
      "networking",
      "forward-deployed-engineering",
    ]);
    expect(topicsForMode("genai")).toEqual([
      "ai-system-design",
      "rag",
      "llm",
      "agentic-systems",
    ]);
    expect(topicsForMode("technical")).toEqual(
      expect.arrayContaining([
        "arrays",
        "sql",
        "concurrency",
        "object-oriented-design",
        "bit-manipulation",
      ]),
    );
    for (const topic of [
      "ai-coding",
      "ai-assisted-coding",
      "code-comprehension-round",
      "company-ai-use-policies",
      "practice-without-cheating",
      "ai-mock-interviewer-for-software-engineers",
    ])
      expect(questionModeForTopic(topic)).toBeNull();
    expect(questionModeForTopic("arrays")).toBe("technical");
    expect(questionModeForTopic("constructor")).toBeNull();
    expect(questionModeForTopic("unknown-topic")).toBeNull();
    expect(isQuestionTopic("rag")).toBe(true);
    expect(isQuestionTopic("__proto__")).toBe(false);
    expect(isQuestionDifficulty("hard")).toBe(true);
    expect(isQuestionDifficulty("extreme")).toBe(false);
  });
});

describe("question index URL parameters", () => {
  it("keeps valid filters and a bounded page", () => {
    expect(
      parseQuestionIndexParams({
        mode: "technical",
        company: "synthetic-co",
        difficulty: "medium",
        topic: "graphs",
        page: "3",
        utm_source: "ignored-silently",
      }),
    ).toEqual({
      filters: {
        mode: "technical",
        company: "synthetic-co",
        difficulty: "medium",
        topic: "graphs",
      },
      page: 3,
      ignored: [],
    });
    expect(parseQuestionIndexParams({})).toEqual({
      filters: {},
      page: 1,
      ignored: [],
    });
  });

  it("drops malicious, repeated, and out-of-range values and names them", () => {
    const parsed = parseQuestionIndexParams({
      mode: "<script>",
      company: ["a", "b"],
      difficulty: "extreme",
      topic: "x".repeat(200),
      page: String(QUESTION_INDEX_MAX_PAGE + 1),
    });
    expect(parsed.filters).toEqual({});
    expect(parsed.page).toBe(1);
    expect(parsed.ignored).toEqual([
      "mode",
      "company",
      "difficulty",
      "topic",
      "page",
    ]);
    for (const page of ["0", "-1", "1.5", "1e3", "abc", ["2"]])
      expect(parseQuestionIndexParams({ page }).ignored).toEqual(["page"]);
    expect(parseQuestionIndexParams({ company: "Bad Slug" }).ignored).toEqual([
      "company",
    ]);
    expect(parseQuestionIndexParams({ mode: "" }).ignored).toEqual([]);
  });

  it("builds stable index and practice paths", () => {
    expect(questionIndexPath({})).toBe("/questions");
    expect(questionIndexPath({ topic: "graphs", mode: "technical" }, 2)).toBe(
      "/questions?mode=technical&topic=graphs&page=2",
    );
    expect(hasQuestionFilters({})).toBe(false);
    expect(hasQuestionFilters({ difficulty: "easy" })).toBe(true);
    expect(questionPracticePath("two-sum", "technical")).toBe(
      "/member/interviews?mode=technical&question=two-sum",
    );
    expect(questionPracticePath("policy-note", null)).toBe(
      "/member/interviews?question=policy-note",
    );
  });

  it("rejects unknown keys and unbounded pages in server input", () => {
    expect(questionCatalogInput.parse({})).toEqual({ page: 1 });
    expect(questionCatalogInput.safeParse({ page: 0 }).success).toBe(false);
    expect(
      questionCatalogInput.safeParse({ page: QUESTION_INDEX_MAX_PAGE + 1 })
        .success,
    ).toBe(false);
    expect(questionCatalogInput.safeParse({ status: "pending" }).success).toBe(
      false,
    );
    expect(questionCatalogInput.safeParse({ topic: "nope" }).success).toBe(
      false,
    );
  });
});

describe("original question practice mode (prompt 64 P1-1)", () => {
  it("maps kinds, and lets a GenAI topic or a mode-mapped topic decide", async () => {
    const { originalQuestionMode } = await import("./question-modes");
    expect(originalQuestionMode("behavioral", "behavioral")).toBe("behavioral");
    expect(originalQuestionMode("system_design", "system-design")).toBe(
      "system_design",
    );
    expect(originalQuestionMode("system_design", "rag")).toBe("genai");
    expect(originalQuestionMode("coding", "trees")).toBe("technical");
    expect(originalQuestionMode("concept", "behavioral")).toBe("behavioral");
    expect(originalQuestionMode("language", "ai-coding")).toBe("technical");
    expect(originalQuestionMode("behavioral", "trees")).toBe("behavioral");
  });
});
