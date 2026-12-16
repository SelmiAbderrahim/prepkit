import { describe, expect, it } from "vitest";

import { locales } from "@/lib/seo/site";
import {
  DIRECTORY_FAMILIES,
  DIRECTORY_GUARD,
  DIRECTORY_PREFIXES,
  directoryCopy,
  directoryEditorial,
  directoryGuardFailures,
  directoryHubPath,
  directoryPath,
} from "./directory-pages";

const copy = {
  title: "Synthetic interview preparation",
  description:
    "A deterministic description long enough to satisfy the editorial threshold.",
  answer:
    "This synthetic answer is deliberately long enough to prove the front-loaded answer boundary without carrying licensed material.",
  sections: [
    {
      heading: "How to use this page",
      body: "Use the attributed links and the clearly separated practice material to build a focused preparation plan for the synthetic fixture.",
    },
  ],
  faqs: [
    {
      question: "Is this fixture real content?",
      answer: "No. It is deterministic test-only copy.",
    },
    {
      question: "Does this contact a network?",
      answer: "No. Every dependency is local or mocked.",
    },
  ],
};

const editorial = {
  copies: Object.fromEntries(locales.map((locale) => [locale, copy])),
  listingSlugs: ["one", "two", "three"],
  questionSlugs: [],
  roadmapSlug: null,
  companySlug: null,
  criteria:
    "An editor reviewed this wholly synthetic fixture against the deterministic publication contract and approved it only for tests.",
  reviewedAt: "2026-09-27T12:00:00.000Z",
  related: [{ family: "topic", slug: "graphs" }],
};

describe("directory editorial contract", () => {
  it("accepts complete unique locale copy and maps every family path", () => {
    expect(directoryCopy.parse(copy)).toEqual(copy);
    expect(directoryEditorial.parse(editorial)).toEqual(editorial);
    expect(
      DIRECTORY_FAMILIES.map((family) => directoryPath(family, "fixture")),
    ).toEqual(
      DIRECTORY_FAMILIES.map(
        (family) => `/${DIRECTORY_PREFIXES[family]}/fixture`,
      ),
    );
    expect(DIRECTORY_FAMILIES.map(directoryHubPath)).toEqual([
      "/best",
      "/roadmaps",
      "/topics",
      "/companies",
      "/languages",
    ]);
  });

  it("requires 3 to 100 distinct selected listing slugs", () => {
    expect(
      directoryEditorial.safeParse({
        ...editorial,
        listingSlugs: ["one", "one", "one"],
      }).success,
    ).toBe(false);
    expect(
      directoryEditorial.safeParse({
        ...editorial,
        listingSlugs: Array.from(
          { length: 100 },
          (_, index) => `item-${index}`,
        ),
      }).success,
    ).toBe(true);
    expect(
      directoryEditorial.safeParse({
        ...editorial,
        listingSlugs: Array.from(
          { length: 101 },
          (_, index) => `item-${index}`,
        ),
      }).success,
    ).toBe(false);
  });

  it("requires 2 to 8 FAQs in each of the eight locale copies", () => {
    expect(Object.keys(editorial.copies)).toEqual(locales);
    expect(
      directoryEditorial.safeParse({
        ...editorial,
        copies: Object.fromEntries(
          locales.map((locale) => [
            locale,
            {
              ...copy,
              faqs: Array.from({ length: 8 }, (_, index) => ({
                question: `Question ${index}?`,
                answer: "This deterministic answer is long enough.",
              })),
            },
          ]),
        ),
      }).success,
    ).toBe(true);
    expect(
      directoryEditorial.safeParse({
        ...editorial,
        copies: {
          ...editorial.copies,
          ar: {
            ...copy,
            faqs: Array.from({ length: 9 }, (_, index) => ({
              question: `Question ${index}?`,
              answer: "This deterministic answer is long enough.",
            })),
          },
        },
      }).success,
    ).toBe(false);
  });

  it("round-trips curated listing reasons and rejects reasons for unselected slugs", () => {
    const enriched = {
      ...editorial,
      copies: Object.fromEntries(
        locales.map((locale) => [
          locale,
          {
            ...copy,
            listingReasons: {
              one: `${locale} reason for selecting the first fixture.`,
            },
          },
        ]),
      ),
    };
    expect(
      directoryEditorial.parse(JSON.parse(JSON.stringify(enriched))).copies.ar
        ?.listingReasons,
    ).toEqual({ one: "ar reason for selecting the first fixture." });
    expect(
      directoryEditorial.safeParse({
        ...enriched,
        copies: {
          ...enriched.copies,
          en: {
            ...enriched.copies.en,
            listingReasons: { unknown: "This slug is not selected." },
          },
        },
      }).success,
    ).toBe(false);
  });

  it.each([
    [
      "missing locale",
      { ...editorial, copies: { ...editorial.copies, ar: undefined } },
    ],
    [
      "extra locale",
      { ...editorial, copies: { ...editorial.copies, xx: copy } },
    ],
    ["too few listings", { ...editorial, listingSlugs: ["one", "two"] }],
    [
      "invalid listing slug",
      { ...editorial, listingSlugs: ["one", "two", "Bad Slug"] },
    ],
    ["invalid question slug", { ...editorial, questionSlugs: ["Bad Slug"] }],
    ["invalid roadmap slug", { ...editorial, roadmapSlug: "Bad Slug" }],
    ["invalid company slug", { ...editorial, companySlug: "Bad Slug" }],
    ["short review criteria", { ...editorial, criteria: "too short" }],
    ["invalid review time", { ...editorial, reviewedAt: "not-a-date" }],
    [
      "invalid related slug",
      { ...editorial, related: [{ family: "best", slug: "Bad Slug" }] },
    ],
  ])("rejects %s", (_name, value) => {
    expect(directoryEditorial.safeParse(value).success).toBe(false);
  });

  it.each([
    ["short title", { ...copy, title: "" }],
    ["short description", { ...copy, description: "short" }],
    ["short answer", { ...copy, answer: "short" }],
    ["missing sections", { ...copy, sections: [] }],
    [
      "short section",
      { ...copy, sections: [{ heading: "Heading", body: "short" }] },
    ],
    ["too few FAQs", { ...copy, faqs: copy.faqs.slice(0, 1) }],
    [
      "short FAQ answer",
      {
        ...copy,
        faqs: [{ question: "Question?", answer: "short" }, copy.faqs[1]],
      },
    ],
  ])("rejects copy with %s", (_name, value) => {
    expect(directoryCopy.safeParse(value).success).toBe(false);
  });
});

describe("directory thin-page guard", () => {
  const listings = (count: number) =>
    Array.from({ length: count }, (_, index) => ({
      type: ["book", "course", "tool"][index % 3] as string,
      party: `Publisher ${index % 3}`,
    }));
  const questions = (count: number) =>
    Array.from({ length: count }, (_, index) => `question-${index}`);
  const input = (family: (typeof DIRECTORY_FAMILIES)[number]) => ({
    listings: listings(DIRECTORY_GUARD.minimumListings[family]),
    questionSlugs: questions(DIRECTORY_GUARD.minimumQuestions[family]),
    roadmapNodes: family === "role" ? DIRECTORY_GUARD.roleRoadmapNodes : null,
    company:
      family === "company"
        ? {
            processes: 1,
            relatedQuestionSlugs: questions(
              DIRECTORY_GUARD.minimumQuestions.company,
            ),
          }
        : null,
  });

  it.each(DIRECTORY_FAMILIES)(
    "keeps the unchanged %s family threshold at minus one, exact, and plus one",
    (family) => {
      const exact = input(family);
      expect(directoryGuardFailures(family, exact)).toEqual([]);
      expect(
        directoryGuardFailures(family, {
          ...exact,
          listings: exact.listings.slice(0, -1),
        }),
      ).toContain("listings");
      const questionSlugs = [...exact.questionSlugs, "question-extra"];
      expect(
        directoryGuardFailures(family, {
          ...exact,
          listings: [...exact.listings, { type: "resource", party: "Extra" }],
          questionSlugs,
          roadmapNodes:
            family === "role" ? DIRECTORY_GUARD.roleRoadmapNodes + 1 : null,
          company:
            family === "company"
              ? { processes: 2, relatedQuestionSlugs: questionSlugs }
              : null,
        }),
      ).toEqual([]);
    },
  );

  it("checks best type and normalized publisher diversity independently", () => {
    const exact = input("best");
    expect(
      directoryGuardFailures("best", {
        ...exact,
        listings: exact.listings.map((item) => ({ ...item, type: "book" })),
      }),
    ).toEqual(["types"]);
    expect(
      directoryGuardFailures("best", {
        ...exact,
        listings: exact.listings.map((item) => ({
          ...item,
          party: "  SAME Publisher  ",
        })),
      }),
    ).toEqual(["publishers"]);
  });

  it("requires a role roadmap and company-owned question membership", () => {
    const role = input("role");
    expect(
      directoryGuardFailures("role", { ...role, roadmapNodes: null }),
    ).toEqual(["roadmap"]);
    expect(
      directoryGuardFailures("role", {
        ...role,
        roadmapNodes: DIRECTORY_GUARD.roleRoadmapNodes - 1,
      }),
    ).toEqual(["roadmap"]);

    const company = input("company");
    expect(
      directoryGuardFailures("company", { ...company, company: null }),
    ).toEqual(["company", "questions"]);
    expect(
      directoryGuardFailures("company", {
        ...company,
        company: { processes: 1, relatedQuestionSlugs: [] },
      }),
    ).toEqual(["questions"]);
  });
});
