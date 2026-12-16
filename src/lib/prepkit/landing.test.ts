import { describe, expect, it } from "vitest";

import {
  LANDING_EXAMPLE_QUERIES,
  SEARCH_POPULAR_QUERY_IDS,
  browseTiles,
  effectivePolicyStatus,
  exampleQueryHref,
  formatLandingDate,
  isLandingPracticeDraft,
  landingDraftMatches,
  landingDraftQuestionId,
  landingQuestionId,
  liveExampleQueries,
  practiceCtaHref,
  safeExternalHref,
  searchActionTarget,
  startFreeHref,
} from "./landing";

describe("landing data contract", () => {
  it("builds every example, practice, and SearchAction URL from route helpers", () => {
    expect(
      LANDING_EXAMPLE_QUERIES.map(({ id }) => exampleQueryHref("ar", id)),
    ).toEqual([
      "/ar/search?topic=system-design",
      "/ar/search?topic=behavioral",
      "/ar/search?role=frontend-engineer",
      "/ar/search?q=dynamic+programming",
    ]);
    // Prompt 62 P1-25: the popular chips no longer offer "Grind 75".
    expect(SEARCH_POPULAR_QUERY_IDS).not.toContain("grind75");
    expect(SEARCH_POPULAR_QUERY_IDS).toContain("dynamicProgramming");
    expect(exampleQueryHref("en", "missing" as never)).toBe("/en/search");
    expect(startFreeHref("ar")).toBe("/ar/sign-in?create=1");
    expect(startFreeHref("ar", true)).toBe("/ar/member");
    expect(practiceCtaHref("ja", "genai", true, { draft: true })).toBe(
      "/ja/member/interviews?mode=genai&draft=1",
    );
    expect(searchActionTarget("https://catalog.example", "ar")).toBe(
      "https://catalog.example/ar/search?q={search_term_string}",
    );
  });

  it("builds browse tiles and popular chips only from non-empty facets", () => {
    const facets = [
      { facet: "role", value: "frontend-engineer", count: 2 },
      { facet: "role", value: "backend-engineer", count: 5 },
      { facet: "role", value: "data-engineer", count: 0 },
      { facet: "topic", value: "system-design", count: 1 },
    ];
    expect(browseTiles("en", facets, "role")).toEqual([
      {
        value: "backend-engineer",
        count: 5,
        href: "/en/search?role=backend-engineer",
      },
      {
        value: "frontend-engineer",
        count: 2,
        href: "/en/search?role=frontend-engineer",
      },
    ]);
    // Free-text chips (Grind 75) have no facet count, so they never show.
    expect(liveExampleQueries(facets)).toEqual(["systemDesign", "frontend"]);
    expect(liveExampleQueries([])).toEqual([]);
  });

  it("accepts only a bounded, key-free practice draft shape", () => {
    const draft = { mode: "behavioral", question: "Q?", answer: "A." };
    expect(isLandingPracticeDraft(draft)).toBe(true);
    expect(isLandingPracticeDraft({ ...draft, mode: "freestyle" })).toBe(false);
    expect(isLandingPracticeDraft({ ...draft, answer: "   " })).toBe(false);
    expect(isLandingPracticeDraft({ ...draft, question: "" })).toBe(false);
    expect(isLandingPracticeDraft({ ...draft, answer: "x".repeat(4001) })).toBe(
      false,
    );
    expect(isLandingPracticeDraft(null)).toBe(false);
    expect(isLandingPracticeDraft("draft")).toBe(false);
    // Prompt 61: a stable question id that matches the mode, or a question uuid.
    expect(landingQuestionId("behavioral")).toBe("landing:behavioral");
    expect(
      isLandingPracticeDraft({ ...draft, questionId: "landing:behavioral" }),
    ).toBe(true);
    expect(
      isLandingPracticeDraft({
        ...draft,
        questionId: "33333333-3333-4333-8333-333333333333",
      }),
    ).toBe(true);
    for (const questionId of ["landing:genai", "javascript:alert(1)", 7])
      expect(isLandingPracticeDraft({ ...draft, questionId })).toBe(false);
  });

  it("matches a stored home draft to the current mode and question only (prompt 62 P1-6)", () => {
    const draft = {
      mode: "behavioral" as const,
      questionId: "landing:behavioral",
      question: "Q?",
      answer: "A.",
    };
    expect(landingDraftQuestionId(draft)).toBe("landing:behavioral");
    // Drafts saved before prompt 61 came from the home sample for their mode.
    const legacy = { mode: "genai" as const, question: "Q?", answer: "A." };
    expect(landingDraftQuestionId(legacy)).toBe("landing:genai");
    expect(
      landingDraftMatches(draft, {
        mode: "behavioral",
        questionId: "landing:behavioral",
      }),
    ).toBe(true);
    expect(
      landingDraftMatches(draft, {
        mode: "technical",
        questionId: "landing:technical",
      }),
    ).toBe(false);
    expect(
      landingDraftMatches(draft, {
        mode: "behavioral",
        questionId: "33333333-3333-4333-8333-333333333333",
      }),
    ).toBe(false);
    expect(
      landingDraftMatches(legacy, {
        mode: "genai",
        questionId: "landing:genai",
      }),
    ).toBe(true);
  });

  it.each([
    [{ allowsAI: "yes", verificationStatus: "verified", stale: false }, "yes"],
    [
      {
        allowsAI: "some_rounds",
        verificationStatus: "unverified",
        stale: false,
      },
      "unknown",
    ],
    [
      { allowsAI: "no", verificationStatus: "verified", stale: true },
      "unknown",
    ],
  ] as const)(
    "maps policy evidence %# to an honest effective state",
    (input, expected) => {
      expect(effectivePolicyStatus(input)).toBe(expected);
    },
  );

  it("links only HTTP policy evidence and formats dates in an explicit UTC locale", () => {
    expect(safeExternalHref("https://evidence.example/policy")).toBe(
      "https://evidence.example/policy",
    );
    expect(safeExternalHref("http://evidence.example/policy")).toBe(
      "http://evidence.example/policy",
    );
    expect(safeExternalHref("javascript:alert(1)")).toBeNull();
    expect(safeExternalHref("not a URL")).toBeNull();
    expect(safeExternalHref(null)).toBeNull();
    expect(formatLandingDate("en", "2026-09-29T23:30:00-11:00")).toBe(
      "Sep 30, 2026",
    );
    expect(formatLandingDate("en", "invalid")).toBeNull();
    expect(formatLandingDate("en", null)).toBeNull();
  });
});
