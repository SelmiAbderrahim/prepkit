// @vitest-environment node
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { locales } from "@/lib/seo/site";
import { fixtureQuestion } from "@/test/fixtures/original-questions";
import { seedCoverage } from "../../../scripts/prepkit-seed/coverage";
import {
  originalQuestionHash,
  originalQuestionSearchText,
  readOriginalQuestions,
} from "../../../scripts/prepkit-seed/original-questions";
import { originalMatchesCandidate } from "../../../scripts/prepkit-seed/page-candidates";
import {
  DIRECTORY_GUARD,
  countedOriginalQuestions,
  directoryEditorial,
  directoryGuardFailures,
  directoryPageFacet,
} from "./directory-pages";
import {
  ORIGINAL_QUESTION_INDEX_PATH,
  originalQuestionIndexPath,
  originalQuestionPath,
  parseOriginalQuestionParams,
} from "./original-question-index";
import {
  ORIGINAL_QUESTION_PATTERNS,
  type OriginalQuestion,
  originalQuestion,
  originalQuestionFile,
} from "./original-questions";

const dirs: string[] = [];
function batchDir(files: Record<string, unknown>) {
  const dir = mkdtempSync(path.join(tmpdir(), "pk-oq-"));
  dirs.push(dir);
  for (const [name, value] of Object.entries(files))
    writeFileSync(
      path.join(dir, name),
      typeof value === "string" ? value : JSON.stringify(value),
    );
  return dir;
}
afterEach(() => {
  for (const dir of dirs.splice(0))
    rmSync(dir, { recursive: true, force: true });
});

describe("original question contract", () => {
  it("accepts a complete eight-locale question", () => {
    expect(originalQuestion.safeParse(fixtureQuestion("ok-one")).success).toBe(
      true,
    );
  });

  it("rejects a missing locale", () => {
    const question = fixtureQuestion("missing-locale");
    const { ja: _ja, ...copies } = question.copies;
    const result = originalQuestion.safeParse({ ...question, copies });
    expect(result.success).toBe(false);
  });

  it("rejects a language question without a language", () => {
    const result = originalQuestion.safeParse(
      fixtureQuestion("lang-missing", { kind: "language", languageId: null }),
    );
    expect(result.success).toBe(false);
    expect(result.error?.issues.map((issue) => issue.path.join("."))).toContain(
      "languageId",
    );
    expect(
      originalQuestion.safeParse(
        fixtureQuestion("python-ok", {
          kind: "language",
          languageId: "python",
        }),
      ).success,
    ).toBe(true);
  });

  it("rejects unknown taxonomy ids, duplicate roles and extra fields", () => {
    const cases: Partial<OriginalQuestion>[] = [
      { topicId: "not-a-topic" },
      { patternId: "not-a-pattern" },
      { languageId: "cobol" },
      { roleIds: ["software-engineer", "software-engineer"] },
    ];
    for (const overrides of cases)
      expect(
        originalQuestion.safeParse(fixtureQuestion("bad-ids", overrides))
          .success,
      ).toBe(false);
    expect(
      originalQuestion.safeParse({
        ...fixtureQuestion("extra"),
        sourceRepo: "x",
      }).success,
    ).toBe(false);
  });

  it("hashes canonically and builds bounded search text", () => {
    const question = fixtureQuestion("hash-me");
    const reordered = Object.fromEntries(
      Object.entries(question).reverse(),
    ) as OriginalQuestion;
    expect(originalQuestionHash(reordered)).toBe(
      originalQuestionHash(question),
    );
    expect(originalQuestionHash(question)).toMatch(/^[a-f0-9]{64}$/);
    expect(originalQuestionSearchText(question)).toContain(
      "Fixture question hash-me en",
    );
  });

  it("lists every base pattern in the registry seed", () => {
    const seed = readFileSync("scripts/seed-prepkit-registries.mjs", "utf8");
    const block = /const BASE_QUESTION_PATTERNS = \[([^\]]+)\]/.exec(seed)?.[1];
    const ids = [...(block ?? "").matchAll(/"([a-z-]+)"/g)].map((m) => m[1]);
    expect(ids).toEqual(ORIGINAL_QUESTION_PATTERNS.slice(0, 8));
  });
});

describe("original question reader and validator", () => {
  const file = (questions: OriginalQuestion[], batch = "batch-one") => ({
    version: 1,
    batch,
    questions,
  });

  it("reads valid batches in slug order", async () => {
    const dir = batchDir({
      "b.json": file([fixtureQuestion("zeta")], "b"),
      "a.json": file([fixtureQuestion("alpha")], "a"),
    });
    const result = await readOriginalQuestions(dir);
    expect(result.problems).toEqual([]);
    expect(result.files).toBe(2);
    expect(result.questions.map((q) => q.slug)).toEqual(["alpha", "zeta"]);
  });

  it("reports duplicate slugs, titles and prompts across files", async () => {
    const one = fixtureQuestion("dup-slug");
    const dir = batchDir({
      "a.json": file([one], "a"),
      "b.json": file([one], "b"),
    });
    const messages = (await readOriginalQuestions(dir)).problems.map(
      (problem) => problem.message,
    );
    expect(messages.some((m) => m.startsWith("duplicate slug dup-slug"))).toBe(
      true,
    );
    expect(messages.some((m) => m.startsWith("duplicate English title"))).toBe(
      true,
    );
    expect(messages.some((m) => m.startsWith("duplicate English prompt"))).toBe(
      true,
    );
  });

  it("reports a missing locale, a language kind without a language and bad JSON", async () => {
    const missing = fixtureQuestion("no-ja");
    const { ja: _ja, ...copies } = missing.copies;
    const dir = batchDir({
      "a.json": file([{ ...missing, copies }], "a"),
      "b.json": file(
        [fixtureQuestion("lang-x", { kind: "language", languageId: null })],
        "b",
      ),
      "c.json": "{not json",
    });
    const result = await readOriginalQuestions(dir);
    const byFile = (name: string) =>
      result.problems.filter((problem) => problem.file.endsWith(name));
    expect(byFile("a.json")[0]?.message).toMatch(/copies/);
    expect(byFile("b.json")[0]?.message).toMatch(/languageId/);
    expect(byFile("c.json")[0]?.message).toMatch(/invalid JSON/);
    expect(result.questions).toEqual([]);
  });

  it("treats a missing directory as empty", async () => {
    const result = await readOriginalQuestions(
      path.join(tmpdir(), "pk-oq-does-not-exist"),
    );
    expect(result).toEqual({ questions: [], problems: [], files: 0 });
    expect(
      originalQuestionFile.safeParse({ version: 1, batch: "x", questions: [] })
        .success,
    ).toBe(false);
  });
});

describe("directory guard with original questions (2026-12-09)", () => {
  const listings = Array.from({ length: 5 }, (_, index) => ({
    type: "resource",
    party: `party-${index}`,
  }));
  const originals = (
    count: number,
    topicId = "trees",
    languageId: string | null = null,
  ) =>
    Array.from({ length: count }, (_, index) => ({
      slug: `oq-${topicId}-${languageId ?? "none"}-${index}`,
      topicId,
      languageId,
    }));
  const base = {
    listings,
    questionSlugs: [] as string[],
    roadmapNodes: null,
    company: null,
  };

  it("keeps the guard thresholds unchanged", () => {
    expect(DIRECTORY_GUARD.minimumQuestions).toEqual({
      best: 0,
      role: 0,
      topic: 8,
      company: 5,
      language: 8,
    });
  });

  it("counts matching originals for a topic page", () => {
    const facet = directoryPageFacet("topic", "trees");
    expect(
      directoryGuardFailures("topic", {
        ...base,
        originalQuestions: originals(8),
        facet,
      }),
    ).toEqual([]);
    expect(
      directoryGuardFailures("topic", {
        ...base,
        questionSlugs: ["a", "b", "c"],
        originalQuestions: originals(5),
        facet,
      }),
    ).toEqual([]);
    expect(
      directoryGuardFailures("topic", {
        ...base,
        originalQuestions: originals(7),
        facet,
      }),
    ).toEqual(["questions"]);
  });

  it("ignores originals on another topic, without a facet, or repeated", () => {
    const facet = directoryPageFacet("topic", "trees");
    expect(
      directoryGuardFailures("topic", {
        ...base,
        originalQuestions: originals(8, "graphs"),
        facet,
      }),
    ).toEqual(["questions"]);
    expect(
      directoryGuardFailures("topic", {
        ...base,
        originalQuestions: originals(8),
      }),
    ).toEqual(["questions"]);
    const one = originals(1);
    expect(
      countedOriginalQuestions("topic", facet, [...one, ...one, ...one]),
    ).toHaveLength(1);
  });

  it("counts originals by language on a language page", () => {
    const facet = directoryPageFacet("language", "cpp");
    expect(facet).toEqual({ topicId: null, languageId: "cplusplus" });
    expect(
      directoryGuardFailures("language", {
        ...base,
        originalQuestions: originals(8, "concurrency", "cplusplus"),
        facet,
      }),
    ).toEqual([]);
    expect(
      directoryGuardFailures("language", {
        ...base,
        originalQuestions: originals(8, "concurrency", "python"),
        facet,
      }),
    ).toEqual(["questions"]);
  });

  it("never counts originals for a company page", () => {
    const input = {
      ...base,
      company: { processes: 2, relatedQuestionSlugs: [] },
      originalQuestions: originals(8),
      facet: { topicId: "trees", languageId: null },
    };
    expect(directoryGuardFailures("company", input)).toEqual(["questions"]);
    expect(
      countedOriginalQuestions("company", input.facet, input.originalQuestions),
    ).toEqual([]);
    expect(directoryPageFacet("company", "trees")).toBeNull();
  });

  it("derives page facets the way candidates are named", () => {
    expect(directoryPageFacet("topic", "trees")?.topicId).toBe("trees");
    expect(
      directoryPageFacet("topic", "behavioral-for-software-engineers")?.topicId,
    ).toBe("behavioral");
    expect(
      directoryPageFacet("topic", "system-design-for-frontend-engineer")
        ?.topicId,
    ).toBe("system-design");
    expect(
      directoryPageFacet("topic", "ai-mock-interviewer-for-software-engineers")
        ?.topicId,
    ).toBe("ai-mock-interviewer-for-software-engineers");
    expect(directoryPageFacet("topic", "not-a-topic")).toBeNull();
    expect(directoryPageFacet("language", "python")?.languageId).toBe("python");
    expect(directoryPageFacet("language", "cobol")).toBeNull();
    expect(directoryPageFacet("best", "trees")).toBeNull();
  });

  it("accepts an optional, distinct, bounded originalQuestionSlugs selection", () => {
    const editorial = {
      copies: Object.fromEntries(
        locales.map((locale) => [
          locale,
          {
            title: `Title ${locale}`,
            description:
              "A deterministic description that is comfortably longer than sixty characters.",
            answer:
              "A deterministic answer that is long enough to satisfy the editorial contract for directory pages here.",
            sections: [
              {
                heading: "Section",
                body: "A deterministic section body long enough for the directory editorial contract to accept it.",
              },
            ],
            faqs: [
              {
                question: "First?",
                answer: "A deterministic first answer here.",
              },
              {
                question: "Second?",
                answer: "A deterministic second answer here.",
              },
            ],
          },
        ]),
      ),
      listingSlugs: ["a", "b", "c"],
      questionSlugs: [],
      roadmapSlug: null,
      companySlug: null,
      criteria:
        "A deterministic editor checked the selection, the guard thresholds and the locale copy for this unit test.",
      reviewedAt: "2026-12-09T00:00:00.000Z",
      related: [],
    };
    expect(directoryEditorial.safeParse(editorial).success).toBe(true);
    expect(
      directoryEditorial.safeParse({
        ...editorial,
        originalQuestionSlugs: ["one", "two"],
      }).success,
    ).toBe(true);
    expect(
      directoryEditorial.safeParse({
        ...editorial,
        originalQuestionSlugs: ["one", "one"],
      }).success,
    ).toBe(false);
    expect(
      directoryEditorial.safeParse({
        ...editorial,
        originalQuestionSlugs: Array.from({ length: 101 }, (_, i) => `s-${i}`),
      }).success,
    ).toBe(false);
  });
});

describe("seed coverage counts originals like the runtime guard", () => {
  const page = (
    id: string,
    family: string,
    facets: Record<string, string>,
  ) => ({
    id,
    family,
    name: id,
    firstTranche: false,
    minimum: family === "company" ? { questions: 5 } : { questions: 8 },
    facets,
  });
  const originals = [
    ...Array.from({ length: 8 }, (_, i) => ({
      slug: `t-${i}`,
      topicId: "trees",
      languageId: null,
    })),
    ...Array.from({ length: 3 }, (_, i) => ({
      slug: `g-${i}`,
      topicId: "concurrency",
      languageId: "go",
    })),
  ];

  it("counts topic and language candidates only", () => {
    const report = seedCoverage(
      [
        page("topic-trees", "topic", { topic: "trees" }),
        page("topic-graphs", "topic", { topic: "graphs" }),
        page("language-go", "language", { language: "go" }),
        page("company-acme", "company", { company: "acme" }),
        page("best-trees", "best", { topic: "trees" }),
      ],
      [],
      new Date("2026-12-10T00:00:00.000Z"),
      [],
      { originals },
    );
    const counts = Object.fromEntries(
      report.pages.map((p) => [p.id, p.approvedCounts.questions ?? 0]),
    );
    expect(counts).toEqual({
      "topic-trees": 8,
      "topic-graphs": 0,
      "language-go": 3,
      "company-acme": 0,
      "best-trees": 0,
    });
  });

  it("matches candidates by family and facet", () => {
    const question = { topicId: "trees", languageId: "go" };
    expect(
      originalMatchesCandidate("topic", { topic: "trees" }, question),
    ).toBe(true);
    expect(
      originalMatchesCandidate("language", { language: "go" }, question),
    ).toBe(true);
    expect(
      originalMatchesCandidate("company", { company: "acme" }, question),
    ).toBe(false);
    expect(originalMatchesCandidate("best", { topic: "trees" }, question)).toBe(
      false,
    );
    expect(originalMatchesCandidate("topic", undefined, question)).toBe(false);
  });
});

describe("original question index URLs", () => {
  it("keeps known filters, drops unknown ones without echoing them", () => {
    expect(
      parseOriginalQuestionParams({
        topic: "trees",
        language: "cobol",
        kind: "coding",
        difficulty: ["easy", "hard"],
        page: "2",
      }),
    ).toEqual({
      filters: { topic: "trees", kind: "coding" },
      page: 2,
      ignored: ["language", "difficulty"],
    });
    expect(parseOriginalQuestionParams({ page: "0" }).ignored).toEqual([
      "page",
    ]);
    expect(parseOriginalQuestionParams({ page: "101" }).page).toBe(1);
  });

  it("builds stable paths", () => {
    expect(originalQuestionIndexPath()).toBe(ORIGINAL_QUESTION_INDEX_PATH);
    expect(
      originalQuestionIndexPath({ difficulty: "easy", topic: "trees" }, 3),
    ).toBe("/questions/practice?topic=trees&difficulty=easy&page=3");
    expect(originalQuestionPath("go-channel-deadlock")).toBe(
      "/questions/practice/go-channel-deadlock",
    );
  });
});

describe("AI engineer contract fields (prompt 67 A.3)", () => {
  it("accepts an optional level and up to three rubric dimensions", () => {
    const base = fixtureQuestion("ai-eng-contract");
    expect(originalQuestion.safeParse(base).success).toBe(true);
    expect(
      originalQuestion.safeParse({
        ...base,
        seniority: "senior",
        rubricDimensions: ["evaluation_thinking", "cost_latency"],
      }).success,
    ).toBe(true);
  });
  it("refuses an unknown level, an unknown or repeated dimension, or more than three", () => {
    const base = fixtureQuestion("ai-eng-contract");
    for (const extra of [
      { seniority: "staff" },
      { rubricDimensions: [] },
      { rubricDimensions: ["job_1"] },
      { rubricDimensions: ["problem_framing"] },
      { rubricDimensions: ["tradeoffs", "tradeoffs"] },
      {
        rubricDimensions: [
          "correctness",
          "communication",
          "tradeoffs",
          "ai_fluency",
        ],
      },
    ])
      expect(originalQuestion.safeParse({ ...base, ...extra }).success).toBe(
        false,
      );
  });
});
