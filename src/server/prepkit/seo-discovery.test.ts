// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  companies: { total: 0, updatedAt: null as string | null },
  rows: [] as Array<{
    slug: string;
    title: string;
    url: string;
    sourceRepo: string | null;
    createdAt: Date;
    publishedAt: string | null;
    updatedAt: Date;
  }>,
  pages: [] as Array<Record<string, unknown>>,
  roadmaps: [] as Array<Record<string, unknown>>,
  roadmapFailure: null as Error | null,
  questions: { total: 0, updatedAt: null as string | null },
  questionFailure: null as Error | null,
}));

vi.mock("react", () => ({
  cache: <T extends (...args: never[]) => unknown>(fn: T) => fn,
}));
vi.mock("@/server/db/client", () => ({
  db: {
    select: () => ({
      from: () => ({
        where: () => ({ orderBy: async () => mocks.rows }),
      }),
    }),
  },
}));
vi.mock("./directory-pages", () => ({
  directoryIndex: async () => mocks.pages,
}));
vi.mock("./roadmap-pages", () => ({
  readRoadmapIndex: async () => {
    if (mocks.roadmapFailure) throw mocks.roadmapFailure;
    return { items: mocks.roadmaps };
  },
}));

// Content-depth (2026-12-09): no approved original questions in these cases.
vi.mock("./original-questions", () => ({
  readOriginalQuestionDiscovery: async () => [],
}));

vi.mock("./company-questions", () => ({
  approvedCompanyFacts: async () => mocks.companies,
  questionCatalogFacets: async () => {
    if (mocks.questionFailure) throw mocks.questionFailure;
    return mocks.questions;
  },
}));

import { seoEntries, seoListings } from "./seo-discovery";

describe("SEO discovery publication boundary", () => {
  beforeEach(() => {
    mocks.rows = [];
    mocks.pages = [];
    mocks.roadmaps = [];
    mocks.roadmapFailure = null;
    mocks.questions = { total: 0, updatedAt: null };
    mocks.questionFailure = null;
    mocks.companies = { total: 0, updatedAt: null };
  });

  it("excludes permanently link-only listings from indexable discovery", async () => {
    mocks.rows = [
      {
        slug: "original-guide",
        title: "Original guide",
        url: "https://example.invalid/original",
        sourceRepo: null,
        createdAt: new Date("2026-09-01T00:00:00Z"),
        publishedAt: "2026-09-02T00:00:00Z",
        updatedAt: new Date("2026-09-03T00:00:00Z"),
      },
      {
        slug: "roadmap-reference",
        title: "Roadmap reference",
        url: "https://roadmap.sh/backend",
        sourceRepo: "developer-roadmap",
        createdAt: new Date("2026-09-01T00:00:00Z"),
        publishedAt: "2026-09-02T00:00:00Z",
        updatedAt: new Date("2026-09-03T00:00:00Z"),
      },
    ];
    await expect(seoListings()).resolves.toEqual([mocks.rows[0]]);
  });

  it("keeps thin metadata-only listings out of discovery (content-depth)", async () => {
    const row = (slug: string, sourceRepo: string | null) => ({
      slug,
      title: slug,
      url: `https://example.invalid/${slug}`,
      sourceRepo,
      createdAt: new Date("2026-09-01T00:00:00Z"),
      publishedAt: "2026-09-02T00:00:00Z",
      updatedAt: new Date("2026-09-03T00:00:00Z"),
    });
    mocks.rows = [
      row("reviewed-handbook-page", "tech-interview-handbook"),
      row("free-book", "free-programming-books"),
      row("awesome-entry", "awesome-go"),
      row("awesome-python-entry", "awesome-python"),
      row("awesome-rust-entry", "awesome-rust"),
    ];
    await expect(seoListings()).resolves.toEqual([mocks.rows[0]]);
  });

  it("maps only public route families and retains truthful update timestamps", async () => {
    mocks.pages = [
      {
        family: "company",
        slug: "synthetic-company",
        updatedAt: "2026-09-20T00:00:00.000Z",
        editorial: { copies: { en: { title: "Synthetic company" } } },
      },
      {
        family: "role",
        slug: "backend-engineer",
        updatedAt: "2026-09-21T00:00:00.000Z",
        editorial: { copies: { en: { title: "Backend roadmap" } } },
      },
      {
        family: "topic",
        slug: "arrays",
        updatedAt: "2026-09-22T00:00:00.000Z",
        editorial: { copies: { en: { title: "Array questions" } } },
      },
    ];
    mocks.rows = [
      {
        slug: "original-guide",
        title: "Original guide",
        url: "https://example.invalid/original",
        sourceRepo: null,
        createdAt: new Date("2026-09-01T00:00:00Z"),
        publishedAt: "2026-09-02T00:00:00Z",
        updatedAt: new Date("2026-09-23T00:00:00Z"),
      },
    ];
    const entries = await seoEntries();
    expect(entries).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          path: "/companies/synthetic-company",
          family: "companies",
          updatedAt: "2026-09-20T00:00:00.000Z",
        }),
        expect.objectContaining({
          path: "/roadmaps/backend-engineer",
          family: "roadmaps",
          updatedAt: "2026-09-21T00:00:00.000Z",
        }),
        expect.objectContaining({
          path: "/topics/arrays",
          family: "programmatic",
          updatedAt: "2026-09-22T00:00:00.000Z",
        }),
        {
          path: "/companies",
          family: "pages",
          updatedAt: "2026-09-20T00:00:00.000Z",
        },
        {
          path: "/topics",
          family: "pages",
          updatedAt: "2026-09-22T00:00:00.000Z",
        },
        expect.objectContaining({
          path: "/listings/original-guide",
          family: "listings",
          updatedAt: "2026-09-23T00:00:00.000Z",
        }),
      ]),
    );
    expect(
      entries.some((entry) => /member|console|search/.test(entry.path)),
    ).toBe(false);
    expect(entries.map((entry) => entry.path)).not.toContain("/best");
  });

  it("uses the newest guard-passing page as each hub lastmod and omits empty hubs", async () => {
    mocks.pages = [
      {
        family: "best",
        slug: "older",
        updatedAt: "2026-09-20T00:00:00.000Z",
        editorial: { copies: { en: { title: "Older" } } },
      },
      {
        family: "best",
        slug: "newer",
        updatedAt: "2026-09-25T00:00:00.000Z",
        editorial: { copies: { en: { title: "Newer" } } },
      },
    ];
    const entries = await seoEntries();
    expect(entries).toContainEqual({
      path: "/best",
      family: "pages",
      updatedAt: "2026-09-25T00:00:00.000Z",
    });
    expect(entries.map((entry) => entry.path)).not.toContain("/languages");
  });

  it("adds the roadmap index and qualified roadmap fallbacks only when a linkable roadmap exists", async () => {
    // Prompt 61 P1.4: no `/roadmaps` index existed; an empty index stays out.
    expect(
      (await seoEntries()).some((entry) => entry.path.startsWith("/roadmaps")),
    ).toBe(false);
    mocks.roadmaps = [
      {
        slug: "backend-path",
        title: "Backend path",
        href: "/roadmaps/backend-engineer",
        linkKind: "directory",
        indexable: true,
        updatedAt: "2026-09-21T00:00:00.000Z",
      },
      {
        slug: "grind-75",
        title: "Grind 75",
        href: "/roadmaps/grind-75",
        linkKind: "roadmap",
        indexable: true,
        updatedAt: "2026-09-24T00:00:00.000Z",
      },
      {
        slug: "thin-roadmap",
        title: "Thin roadmap",
        href: "/roadmaps/thin-roadmap",
        linkKind: "roadmap",
        indexable: false,
        updatedAt: "2026-09-25T00:00:00.000Z",
      },
    ];
    const entries = await seoEntries();
    expect(entries).toEqual(
      expect.arrayContaining([
        {
          path: "/roadmaps",
          family: "pages",
          updatedAt: "2026-09-25T00:00:00.000Z",
        },
        {
          path: "/roadmaps/grind-75",
          family: "roadmaps",
          updatedAt: "2026-09-24T00:00:00.000Z",
          titles: { en: "Grind 75" },
        },
        // Prompt 68: the path picker's bare page joins the roadmaps family.
        {
          path: "/roadmaps/start",
          family: "roadmaps",
          updatedAt: "2026-09-25T00:00:00.000Z",
        },
      ]),
    );
    // Directory-backed roadmaps are discovered through their role page, and
    // thin fallbacks are noindex, so neither is listed twice or at all.
    expect(entries.map((entry) => entry.path)).not.toContain(
      "/roadmaps/thin-roadmap",
    );
    expect(
      entries.filter((entry) => entry.path === "/roadmaps/backend-engineer"),
    ).toHaveLength(0);
    // A failed roadmap read never publishes a guessed index.
    mocks.roadmapFailure = new Error("database offline");
    await expect(seoEntries()).rejects.toThrow("database offline");
  });

  it("adds the question index as a pages entry only when approved questions exist (prompt 61)", async () => {
    expect(
      (await seoEntries()).some((entry) => entry.path === "/questions"),
    ).toBe(false);
    mocks.questions = { total: 75, updatedAt: "2026-10-02T09:45:00.000Z" };
    const entries = await seoEntries();
    expect(entries).toContainEqual({
      path: "/questions",
      family: "pages",
      updatedAt: "2026-10-02T09:45:00.000Z",
    });
    // Filtered variants and question detail pages are never listed.
    expect(
      entries.filter((entry) => entry.path.startsWith("/questions")),
    ).toHaveLength(1);
    mocks.questionFailure = new Error("database offline");
    await expect(seoEntries()).rejects.toThrow("database offline");
  });

  it("adds the company AI-policy index only when approved companies exist (prompt 61 P4.2)", async () => {
    expect(
      (await seoEntries()).some(
        (entry) => entry.path === "/companies/ai-policies",
      ),
    ).toBe(false);
    mocks.companies = { total: 12, updatedAt: "2026-10-04T08:00:00.000Z" };
    const entries = await seoEntries();
    expect(entries).toContainEqual({
      path: "/companies/ai-policies",
      family: "pages",
      updatedAt: "2026-10-04T08:00:00.000Z",
    });
    // Filtered policy views are noindex and never listed.
    expect(
      entries.filter((entry) => entry.path.includes("policy=")),
    ).toHaveLength(0);
  });
});
