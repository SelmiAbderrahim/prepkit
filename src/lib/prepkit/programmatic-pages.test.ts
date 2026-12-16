// @vitest-environment node
import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { locales } from "@/lib/seo/site";
import {
  familyEligibility,
  preparedCompanyCoverage,
  preparedOriginalCoverage,
  preparedQuestionCoverage,
  preparedRoadmapCoverage,
  seedCoverage,
} from "../../../scripts/prepkit-seed/coverage";
import {
  directoryPagesFile,
  editorialHash,
} from "../../../scripts/prepkit-seed/directory-pages";
import { readOriginalQuestions } from "../../../scripts/prepkit-seed/original-questions";
import {
  candidateCompanySlugs,
  generatePageCandidates,
  reviewedListingFacets,
} from "../../../scripts/prepkit-seed/page-candidates";

const json = (path: string) => JSON.parse(readFileSync(path, "utf8"));
const checkedInPages = json("data/prepkit-seed/directory-pages.json");

const prompt14ProductionFiles = [
  "src/app/[locale]/(prepkit)/(directory)/best/page.tsx",
  "src/app/[locale]/(prepkit)/(directory)/companies/page.tsx",
  "src/app/[locale]/(prepkit)/(directory)/languages/page.tsx",
  "src/app/[locale]/(prepkit)/(directory)/sitemap/page.tsx",
  "src/app/[locale]/(prepkit)/(directory)/topics/page.tsx",
  "src/app/[locale]/feed.xml/route.ts",
  "src/app/llms.txt/route.ts",
  "src/components/prepkit/detail/listing-detail.tsx",
  "src/components/prepkit/detail/question-detail.tsx",
  "src/components/prepkit/directory-backlinks.tsx",
  "src/components/prepkit/directory-hub.tsx",
  "src/components/prepkit/directory-page.tsx",
  "src/lib/prepkit/directory-pages.ts",
  "src/server/prepkit/directory-pages.ts",
  "src/server/prepkit/seo-discovery.ts",
] as const;

describe("prompt 14 checked-in programmatic page evidence", () => {
  it("keeps every prompt 14 production source in the PrepKit coverage manifest", () => {
    const manifest = new Set<string>(
      json("quality/prepkit-source-manifest.json"),
    );
    expect(
      prompt14ProductionFiles.filter((source) => !manifest.has(source)),
    ).toEqual([]);
  });

  it("validates all 57 approved editorials with 3-100 selections, 2-8 FAQs, and eight locales", () => {
    const manifest = directoryPagesFile.parse(checkedInPages);
    // Prompt 67 A.2 adds the AI engineer role page; its three topic pages
    // wait in directory-pages-drafts/ until their questions are approved.
    expect(manifest.pages).toHaveLength(57);
    expect(
      manifest.pages.reduce<Record<string, number>>((counts, page) => {
        counts[page.family] = (counts[page.family] ?? 0) + 1;
        return counts;
      }, {}),
    ).toEqual({ best: 16, role: 12, topic: 18, language: 11 });
    for (const page of manifest.pages) {
      expect(Object.keys(page.editorial.copies)).toEqual(locales);
      expect(new Set(page.editorial.listingSlugs).size).toBe(
        page.editorial.listingSlugs.length,
      );
      expect(page.editorial.listingSlugs.length).toBeGreaterThanOrEqual(3);
      expect(page.editorial.listingSlugs.length).toBeLessThanOrEqual(100);
      for (const locale of locales) {
        const copy = page.editorial.copies[locale];
        expect(copy?.faqs.length).toBeGreaterThanOrEqual(2);
        expect(copy?.faqs.length).toBeLessThanOrEqual(8);
      }
    }
  });

  it.each([
    [
      "duplicate path",
      (manifest: typeof checkedInPages) => {
        manifest.pages.push(structuredClone(manifest.pages[0]));
      },
      "duplicate-page",
    ],
    [
      "duplicate English answer",
      (manifest: typeof checkedInPages) => {
        manifest.pages[1].editorial.copies.en.answer =
          manifest.pages[0].editorial.copies.en.answer;
      },
      "duplicate-answer",
    ],
    [
      "self-related page",
      (manifest: typeof checkedInPages) => {
        const page = manifest.pages[0];
        page.editorial.related = [{ family: page.family, slug: page.slug }];
      },
      "self-related",
    ],
  ] as const)("rejects a %s manifest", (_name, mutate, message) => {
    const manifest = structuredClone(checkedInPages);
    mutate(manifest);
    const result = directoryPagesFile.safeParse(manifest);
    expect(result.success).toBe(false);
    if (!result.success)
      expect(result.error.issues.map((issue) => issue.message)).toContain(
        message,
      );
  });

  it("hashes editorial independent of object key insertion order", () => {
    const editorial = checkedInPages.pages[0].editorial;
    const reversed = Object.fromEntries(Object.entries(editorial).reverse());
    expect(editorialHash(reversed)).toBe(editorialHash(editorial));
  });
});

describe("prompt 14 prepared eligibility evidence", () => {
  it("projects reviewed roadmaps, public questions, and company processes without guessing", () => {
    const roadmaps = preparedRoadmapCoverage(
      json("data/prepkit-seed/roadmap-definitions.json"),
    );
    const questions = preparedQuestionCoverage(
      json("data/prepkit-seed/question-references.json"),
    );
    const companies = preparedCompanyCoverage(
      json("data/prepkit-seed/ai-policy-register.json"),
      json("data/prepkit-seed/company-policy-revisions.json"),
    );
    expect(roadmaps).toHaveLength(16);
    expect(roadmaps.every((row) => row.nodes > 0)).toBe(true);
    expect(questions).toHaveLength(103);
    expect(
      questions.every(
        (row) => Array.isArray(row.languages) && Array.isArray(row.companies),
      ),
    ).toBe(true);
    expect(companies).toHaveLength(25);
    expect(companies.every((row) => row.processes > 0)).toBe(true);
  });

  it("reproduces the recorded per-family eligibility totals and failing reasons deterministically", () => {
    const report = json("data/prepkit-seed/coverage.json");
    const first = familyEligibility(report.pages);
    const second = familyEligibility(structuredClone(report.pages).reverse());
    expect(second).toEqual(first);
    // Content-depth regeneration 2026-12-10: reviewed field backfill,
    // link quarantine and validated original questions; round two added 63
    // reviewed listings (runbook section 9). Prompt 65 taxonomy: nine FDE
    // candidates, none eligible before FDE listings and pages exist.
    // Prompt 65 data (2026-12-11): the FDE roadmap, reviewed FDE facet
    // overrides and five register-only companies; role and topic FDE pass.
    // Prompt 67 A.1 and A.2 (2026-12-13): the `ai-engineer` role, its
    // 41-node roadmap and 18 reviewed role overrides add 20 candidates
    // (one role, 13 best, six role-scoped topic); role AI engineer is
    // eligible; no new best or topic candidate is.
    expect(first).toEqual({
      best: {
        candidates: 275,
        eligible: 24,
        failing: { listings: 204, publishers: 230, types: 245 },
      },
      role: {
        candidates: 13,
        eligible: 12,
        failing: { listings: 1 },
      },
      topic: {
        candidates: 96,
        eligible: 40,
        failing: {
          datedSources: 8,
          guides: 8,
          listings: 46,
          questions: 24,
        },
      },
      company: {
        candidates: 25,
        eligible: 0,
        failing: { listings: 25, questions: 25 },
      },
      language: { candidates: 11, eligible: 11, failing: {} },
    });
  });

  it("rebuilds prepared coverage with the revision-only company candidate", async () => {
    const approved = json("data/prepkit-seed/approved.json");
    const register = json("data/prepkit-seed/ai-policy-register.json");
    const revisions = json("data/prepkit-seed/company-policy-revisions.json");
    const questions = preparedQuestionCoverage(
      json("data/prepkit-seed/question-references.json"),
    );
    const companies = preparedCompanyCoverage(register, revisions);
    const roadmaps = preparedRoadmapCoverage(
      json("data/prepkit-seed/roadmap-definitions.json"),
    );
    const candidates = generatePageCandidates({
      existing: json("data/prepkit-seed/launch-pages.json"),
      companies: candidateCompanySlugs(
        [...register, ...revisions.rows],
        approved,
      ),
      listings: reviewedListingFacets(approved),
    });
    expect(candidates).toHaveLength(420);
    expect(candidates).toContainEqual(
      expect.objectContaining({
        family: "company",
        facets: { company: "canonical" },
      }),
    );

    const checkedIn = json("data/prepkit-seed/coverage.json");
    const rebuilt = seedCoverage(
      candidates,
      approved,
      new Date(checkedIn.evaluatedAt),
      roadmaps,
      // The CLI counts validated original questions since 2026-12-09.
      {
        questions,
        companies,
        originals: preparedOriginalCoverage(
          (await readOriginalQuestions()).questions,
        ),
      },
    );
    expect(rebuilt.eligibility).toEqual(checkedIn.eligibility);
    expect(rebuilt.pages.map((page) => page.id)).toEqual(
      checkedIn.pages.map((page: { id: string }) => page.id),
    );
  });
});
