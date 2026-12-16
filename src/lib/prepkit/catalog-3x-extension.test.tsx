import { readFileSync } from "node:fs";

import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { localeConfigs, locales } from "@/lib/seo/site";
import {
  runtimeGuardFailures,
  seedCoverage,
} from "../../../scripts/prepkit-seed/coverage";
import {
  SEED_EDITORIAL_MAX_ENTRIES,
  SEED_MANIFEST_MAX_RECORDS,
} from "../../../scripts/prepkit-seed/import";
import {
  candidateCompanySlugs,
  generatePageCandidates,
  reviewedListingFacets,
} from "../../../scripts/prepkit-seed/page-candidates";
import { DIRECTORY_GUARD, type DirectoryFamily } from "./directory-pages";
import { QUESTION_MODE_BY_TOPIC } from "./question-modes";

const catalog = (locale: string) =>
  JSON.parse(readFileSync(`messages/${locale}.json`, "utf8")) as {
    prepkit: {
      registries: {
        roles: Record<string, string>;
        topics: Record<string, string>;
      };
      console: { work: { fields: Record<string, string> } };
    };
  };

describe("prompt 02 registry-driven page candidates", () => {
  const historical = [
    {
      id: "role-frontend",
      family: "role",
      name: "Historical frontend name",
      firstTranche: true,
      minimum: { listings: 17, roadmaps: 1, nodes: 8 },
      historicalNote: "keep this field",
    },
    {
      id: "best-react",
      family: "best",
      name: "Hand-curated React",
      firstTranche: false,
      minimum: { listings: 8, types: 3, publishers: 3 },
    },
  ] as const;

  it("preserves historical ids, fields, and order while applying aliases", () => {
    const pages = generatePageCandidates({
      existing: historical,
      companies: [],
    });
    expect(pages.slice(0, 2)).toMatchObject(historical);
    expect(pages[0]).toMatchObject({
      id: "role-frontend",
      name: "Historical frontend name",
      firstTranche: true,
      minimum: { listings: 17, roadmaps: 1, nodes: 8 },
      historicalNote: "keep this field",
      facets: { role: "frontend-engineer" },
    });
    expect(pages.map(({ id }) => id)).toEqual(
      expect.arrayContaining([
        "best-frontend",
        "best-sre",
        "topic-behavioral-for-software-engineers",
        "language-cpp",
        "best-security-engineer",
        "topic-security",
      ]),
    );
  });

  it("generates open pairs only from reviewed evidence and excludes invalid generic pairs", () => {
    const input = {
      existing: historical,
      companies: ["synthetic-company"],
      listings: [
        {
          roles: ["backend-engineer"],
          tags: ["arrays"],
          languages: ["typescript"],
        },
        {
          roles: ["software-engineer"],
          tags: ["graphs"],
          languages: ["javascript"],
        },
      ],
    } as const;
    const first = generatePageCandidates(input);
    const second = generatePageCandidates(input);
    const ids = first.map(({ id }) => id);

    expect(second).toEqual(first);
    expect(ids).toEqual(
      expect.arrayContaining([
        "best-arrays-for-backend-engineer",
        "topic-arrays-for-backend-engineer",
        "best-typescript-for-backend-engineer",
        "best-typescript-arrays",
        "company-synthetic-company",
      ]),
    );
    expect(ids).not.toContain("best-graphs-for-software-engineer");
    expect(ids).not.toContain("best-javascript-behavioral");
    expect(ids).not.toContain("best-security-for-backend-engineer");
  });

  it("fails on family conflicts and ids longer than 80 characters", () => {
    expect(() =>
      generatePageCandidates({
        existing: [
          {
            id: "best-algorithms",
            family: "topic",
            name: "Conflict",
            firstTranche: false,
            minimum: { listings: 3 },
          },
        ],
        companies: [],
      }),
    ).toThrow("candidate-family-conflict:best-algorithms");
    expect(() =>
      generatePageCandidates({
        existing: [],
        companies: ["a".repeat(75)],
      }),
    ).toThrow("candidate-id-too-long");
  });

  it("normalizes reviewed company and listing inputs without inventing facets", () => {
    expect(
      candidateCompanySlugs(
        [{ company: "Example & Co." }, { company: "Example & Co." }],
        [
          { kind: "company", data: { slug: "approved-company" } },
          { kind: "listing", data: { slug: "ignored" } },
        ],
      ),
    ).toEqual(["approved-company", "example-co"]);
    expect(
      reviewedListingFacets([
        {
          kind: "listing",
          data: {
            tags: ["arrays"],
            roles: ["backend-engineer"],
            languages: ["typescript"],
          },
        },
        { kind: "company", data: {} },
        { kind: "listing", data: { tags: "unknown" } },
      ]),
    ).toEqual([
      {
        tags: ["arrays"],
        roles: ["backend-engineer"],
        languages: ["typescript"],
      },
      { tags: [], roles: [], languages: [] },
    ]);
  });
});

describe("prompt 02 launch guard boundaries", () => {
  const counts = (family: DirectoryFamily) => ({
    listings: DIRECTORY_GUARD.minimumListings[family],
    types: DIRECTORY_GUARD.bestListingTypes,
    publishers: DIRECTORY_GUARD.bestPublishers,
    questions: DIRECTORY_GUARD.minimumQuestions[family],
    roadmaps: family === "role" ? 1 : 0,
    nodes: DIRECTORY_GUARD.roleRoadmapNodes,
    processes: family === "company" ? 1 : 0,
  });
  const dimensions: Record<DirectoryFamily, readonly string[]> = {
    best: ["listings", "types", "publishers"],
    role: ["listings", "roadmaps", "nodes"],
    topic: ["listings", "questions"],
    company: ["listings", "processes", "questions"],
    language: ["listings", "questions"],
  };

  it.each(Object.entries(dimensions))(
    "matches the %s runtime guard at threshold minus one, at, and plus one",
    (family, keys) => {
      const exact = counts(family as DirectoryFamily);
      expect(runtimeGuardFailures(family, exact)).toEqual([]);
      expect(
        runtimeGuardFailures(
          family,
          Object.fromEntries(
            Object.entries(exact).map(([key, value]) => [
              key,
              keys.includes(key) ? value + 1 : value,
            ]),
          ),
        ),
      ).toEqual([]);
      for (const key of keys) {
        const below = { ...exact, [key]: exact[key as keyof typeof exact] - 1 };
        expect(runtimeGuardFailures(family, below)).toContainEqual(
          expect.stringMatching(new RegExp(` ${key}$`)),
        );
      }
    },
  );

  it("fails closed for an unknown family", () => {
    expect(runtimeGuardFailures("unknown", {})).toEqual([
      "unknown family unknown",
    ]);
  });

  it("makes a role eligible with one eight-node roadmap and rejects seven nodes", () => {
    const approved = JSON.parse(
      readFileSync("data/prepkit-seed/approved.json", "utf8"),
    ) as Array<
      Record<string, unknown> & {
        kind: "listing";
        data: Record<string, unknown>;
        evidence: Record<string, unknown>;
      }
    >;
    const records = approved.slice(0, 5).map((record) => ({
      ...record,
      data: { ...record.data, roles: ["security-engineer"] },
      evidence: {
        ...record.evidence,
        launchPages: [],
        fetchedAt: "2026-10-03T12:00:00.000Z",
        reviewedAt: "2026-10-03T12:00:00.000Z",
        linkCheckedAt: "2026-10-03T12:00:00.000Z",
      },
    }));
    const pages = [
      {
        id: "role-security-engineer",
        family: "role",
        name: "Security engineer",
        firstTranche: false,
        minimum: { listings: 5, roadmaps: 1, nodes: 8 },
        facets: { role: "security-engineer" },
      },
    ];
    const now = new Date("2026-10-03T12:00:00.000Z");
    const eligible = seedCoverage(pages, records, now, [
      { roleId: "security-engineer", nodes: 8 },
    ]);
    expect(eligible.evaluatedAt).toBe("2026-10-03T12:00:00.000Z");
    expect(eligible.pages[0]).toMatchObject({
      approvedCounts: { listings: 5, roadmaps: 1, nodes: 8 },
      launchEligible: true,
    });
    expect(
      seedCoverage(pages, records, now, [
        { roleId: "security-engineer", nodes: 7 },
      ]).pages[0],
    ).toMatchObject({
      launchEligible: false,
      reason: expect.stringContaining("7/8 nodes"),
    });
    expect(
      seedCoverage(pages, records, now, [
        { roleId: "security-engineer", nodes: 7 },
        { roleId: "security-engineer", nodes: 8 },
      ]).pages[0],
    ).toMatchObject({
      approvedCounts: { roadmaps: 2, nodes: 8 },
      launchEligible: true,
    });
  });
});

describe("prompt 02 taxonomy locale and capacity contracts", () => {
  it("has every new facet label in all eight catalogs", () => {
    expect(locales).toEqual(["en", "es", "fr", "de", "ar", "ru", "zh", "ja"]);
    for (const locale of locales) {
      const messages = catalog(locale);
      expect(messages.prepkit.registries.roles["security-engineer"]).toEqual(
        expect.any(String),
      );
      expect(messages.prepkit.registries.topics.security).toEqual(
        expect.any(String),
      );
    }
  });

  it.each(["en", "ar"] as const)(
    "renders the %s taxonomy fixture with its configured direction",
    (locale) => {
      const messages = catalog(locale);
      const roleLabel = messages.prepkit.registries.roles["security-engineer"];
      if (!roleLabel)
        throw new Error(`missing ${locale} security engineer label`);
      const { unmount } = render(
        <section
          lang={localeConfigs[locale].tag}
          dir={localeConfigs[locale].dir}
        >
          <span>{roleLabel}</span>
        </section>,
      );
      const section = screen.getByText(roleLabel).parentElement;
      expect(section).toHaveAttribute("lang", localeConfigs[locale].tag);
      expect(section).toHaveAttribute("dir", locale === "ar" ? "rtl" : "ltr");
      unmount();
    },
  );

  it("keeps unreviewed security questions null and the 3x import caps bounded", () => {
    expect(QUESTION_MODE_BY_TOPIC.security).toBeNull();
    expect(SEED_MANIFEST_MAX_RECORDS).toBe(3_500);
    expect(SEED_EDITORIAL_MAX_ENTRIES).toBe(2_500);
  });
});
