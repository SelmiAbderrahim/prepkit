import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  class ListingError extends Error {
    constructor(public code: string) {
      super(code);
    }
  }
  class EditorialError extends Error {
    constructor(public code: string) {
      super(code);
    }
  }
  class RoadmapError extends Error {
    constructor(public code: string) {
      super(code);
    }
  }
  return {
    selections: [] as unknown[][],
    revision: [{ value: "revision-1" }] as unknown[],
    listing: vi.fn(),
    question: vi.fn(),
    roadmap: vi.fn(),
    company: vi.fn(),
    linkOnly: vi.fn(() => false),
    revalidateTag: vi.fn(),
    notFound: vi.fn(() => {
      throw new Error("NEXT_NOT_FOUND");
    }),
    ListingError,
    EditorialError,
    RoadmapError,
  };
});

function query() {
  let consumed = false;
  const take = () => {
    if (consumed) throw new Error("query consumed twice");
    consumed = true;
    const value = mocks.selections.shift();
    if (!value) throw new Error("missing synthetic select result");
    return value;
  };
  const chain = {
    from: () => chain,
    where: () => chain,
    limit: async () => take(),
    // biome-ignore lint/suspicious/noThenProperty: Drizzle select builders are awaitable.
    then: (
      resolve: (value: unknown[]) => unknown,
      reject: (error: unknown) => unknown,
    ) => Promise.resolve(take()).then(resolve, reject),
  };
  return chain;
}

vi.mock("drizzle-orm", () => ({
  and: (...values: unknown[]) => values,
  eq: (...values: unknown[]) => values,
  sql: Object.assign((...values: unknown[]) => values, {
    identifier: (value: string) => value,
    join: (value: unknown[]) => value,
  }),
}));
vi.mock("next/cache", () => ({
  unstable_cache: (fn: unknown) => fn,
  revalidateTag: mocks.revalidateTag,
}));
vi.mock("next/navigation", () => ({ notFound: mocks.notFound }));
vi.mock("react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react")>()),
  cache: (fn: unknown) => fn,
}));
vi.mock("@/server/db/client", () => ({
  db: {
    select: () => query(),
    execute: async () => mocks.revision,
  },
}));
vi.mock("@/server/db/schema", () => ({
  directoryPages: {
    family: "family",
    slug: "slug",
    status: "status",
    editorial: "editorial",
  },
}));
vi.mock("@/lib/prepkit/ingestion", () => ({
  isPermanentlyLinkOnly: mocks.linkOnly,
}));
vi.mock("./listing-search", () => ({ listingBySlug: mocks.listing }));
vi.mock("./listings", () => ({ ListingError: mocks.ListingError }));
vi.mock("./company-questions", () => ({
  EditorialError: mocks.EditorialError,
  questionBySlug: mocks.question,
  companyBySlug: mocks.company,
}));
// Content-depth (2026-12-09): no selected original questions in these cases.
vi.mock("./original-questions", () => ({
  originalQuestionsBySlugs: async () => [],
}));
vi.mock("./roadmaps", () => ({
  RoadmapError: mocks.RoadmapError,
  roadmapBySlug: mocks.roadmap,
}));

import { directoryEditorial } from "@/lib/prepkit/directory-pages";
import { locales } from "@/lib/seo/site";
import {
  DIRECTORY_CACHE_TAG,
  DIRECTORY_REVALIDATE,
  directoryIndex,
  guardDirectoryRequest,
  invalidateDirectoryPages,
  readDirectoryPage,
  readRoadmapFallback,
} from "./directory-pages";

const answer =
  "This deterministic front-loaded answer is long enough to satisfy the editorial guard and contains no licensed source material.";
const copy = {
  title: "Synthetic preparation page",
  description:
    "A deterministic directory description that is long enough for the publication contract.",
  answer,
  sections: [
    {
      heading: "Synthetic section",
      body: "This deterministic section body is long enough to satisfy the publication threshold without using any external content.",
    },
  ],
  faqs: [
    { question: "What is this?", answer: "A deterministic test-only fixture." },
    {
      question: "Does it use real data?",
      answer: "No, it is entirely synthetic test data.",
    },
  ],
};
const editorial = {
  copies: Object.fromEntries(locales.map((locale) => [locale, copy])),
  listingSlugs: Array.from({ length: 8 }, (_, index) => `listing-${index}`),
  questionSlugs: Array.from({ length: 8 }, (_, index) => `question-${index}`),
  roadmapSlug: "fixture-roadmap",
  companySlug: "fixture-company",
  criteria:
    "A synthetic editor reviewed this deterministic test page against all publication requirements before approval.",
  reviewedAt: "2026-09-26T12:00:00.000Z",
  related: [],
};
const record = {
  editorial,
  updatedAt: new Date("2026-09-26T12:00:00.000Z"),
};
const listing = (index: number) => ({
  id: `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
  slug: `listing-${index}`,
  type: ["book", "course", "tool"][index % 3],
  updatedAt: "2026-09-26T13:00:00.000Z",
  attribution: { party: `Fixture party ${index % 3}` },
});
const question = (index: number) => ({
  id: `10000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
  slug: `question-${index}`,
  body: "must never render",
  lastSynced: index === 0 ? null : new Date("2026-09-26T13:00:00.000Z"),
  createdAt: new Date("2026-09-26T12:00:00.000Z"),
  updatedAt: new Date("2026-09-26T14:00:00.000Z"),
});
const branch = (depth: number): unknown => ({
  children: depth > 1 ? [branch(depth - 1)] : [],
});
const roadmap = {
  root: branch(8),
  sourceRepo: "fixture/source",
  lastSynced: new Date("2026-09-26T13:00:00.000Z"),
  createdAt: new Date("2026-09-26T12:00:00.000Z"),
  updatedAt: new Date("2026-09-26T15:00:00.000Z"),
};
const company = {
  interviewProcess: [
    {
      name: "Synthetic round",
      sourceUrl: "https://example.invalid/stage-source",
      sourcePublishedAt: "2026-09-01",
    },
  ],
  relatedQuestions: Array.from({ length: 8 }, (_, index) => ({
    slug: `question-${index}`,
  })),
  sourcePublishedAt: new Date("2026-09-01T00:00:00.000Z"),
  verifiedAt: new Date("2026-09-26T00:00:00.000Z"),
  createdAt: new Date("2026-09-01T00:00:00.000Z"),
  updatedAt: new Date("2026-09-26T16:00:00.000Z"),
};

function stage(
  overrides: Partial<typeof editorial> = {},
  duplicateRows?: unknown[],
) {
  const value = { ...editorial, ...overrides };
  mocks.selections.push(
    [{ ...record, editorial: value }],
    [{ count: duplicateRows?.length ?? 1 }],
  );
  return value;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-09-27T12:00:00.000Z"));
  mocks.selections.length = 0;
  mocks.revision = [{ value: "revision-1" }];
  mocks.listing
    .mockReset()
    .mockImplementation((_db, slug: string) =>
      Promise.resolve(listing(Number(slug.split("-").at(-1)))),
    );
  mocks.question
    .mockReset()
    .mockImplementation((_db, slug: string) =>
      Promise.resolve(question(Number(slug.split("-").at(-1)))),
    );
  mocks.roadmap.mockReset().mockResolvedValue(roadmap);
  mocks.company.mockReset().mockResolvedValue(company);
  mocks.linkOnly.mockReset().mockReturnValue(false);
  mocks.revalidateTag.mockReset();
  mocks.notFound.mockClear();
});

describe("directory page publication service", () => {
  it("publishes a best page without optional roadmap or company aggregates", async () => {
    stage({ roadmapSlug: null, companySlug: null } as never);
    const page = await readDirectoryPage("best", "fixture-best");
    expect(page).toMatchObject({ roadmap: null, company: null });
    expect(mocks.roadmap).not.toHaveBeenCalled();
    expect(mocks.company).not.toHaveBeenCalled();
  });

  it("serializes a roadmap whose upstream sync time is absent", async () => {
    mocks.roadmap.mockResolvedValue({ ...roadmap, lastSynced: null });
    stage();
    const page = await readDirectoryPage("role", "fixture-role");
    expect(page).not.toBeNull();
    expect(page?.roadmap?.lastSynced).toBeNull();
  });

  it("publishes every family at its exact threshold and strips question bodies", async () => {
    const parsed = directoryEditorial.safeParse(editorial);
    expect(parsed.success ? [] : parsed.error.issues).toEqual([]);
    for (const family of [
      "best",
      "role",
      "topic",
      "company",
      "language",
    ] as const) {
      stage();
      const page = await readDirectoryPage(family, `fixture-${family}`);
      expect(page?.family).toBe(family);
      expect(page?.questions).toHaveLength(8);
      expect(page?.questions[0]).toMatchObject({
        body: null,
        lastSynced: null,
      });
      expect(page?.questions[1]?.lastSynced).toBe("2026-09-26T13:00:00.000Z");
      expect(page?.roadmap?.lastSynced).toBe("2026-09-26T13:00:00.000Z");
      expect(page?.roadmap?.createdAt).toBe("2026-09-26T12:00:00.000Z");
      expect(page?.company?.verifiedAt).toBe("2026-09-26T00:00:00.000Z");
      if (family === "company") {
        if (!page) throw new Error("company page did not pass its guard");
        expect(page.company?.interviewProcess[0]).toMatchObject({
          sourceUrl: "https://example.invalid/stage-source",
          sourcePublishedAt: "2026-09-01",
        });
      }
      expect(page?.updatedAt).toBe("2026-09-26T16:00:00.000Z");
    }
    expect(DIRECTORY_REVALIDATE).toBe(60);
  });

  it("returns reviewed listing reasons without generating missing reasons", async () => {
    const copies = Object.fromEntries(
      locales.map((locale) => [
        locale,
        {
          ...copy,
          ...(locale === "en"
            ? { listingReasons: { "listing-0": "A reviewed fixture reason." } }
            : {}),
        },
      ]),
    );
    stage({ copies } as never);
    const page = await readDirectoryPage("best", "listing-reasons");
    if (!page) throw new Error("listing reasons page did not pass its guard");
    expect(page.editorial.copies.en?.listingReasons).toEqual({
      "listing-0": "A reviewed fixture reason.",
    });
    expect(page.editorial.copies.ar?.listingReasons).toBeUndefined();
  });

  it("publishes every family above its numeric guard thresholds", async () => {
    const nineListings = Array.from(
      { length: 9 },
      (_, index) => `listing-${index}`,
    );
    const nineQuestions = Array.from(
      { length: 9 },
      (_, index) => `question-${index}`,
    );
    for (const family of [
      "best",
      "role",
      "topic",
      "company",
      "language",
    ] as const) {
      stage({
        listingSlugs:
          family === "best" ? nineListings : nineListings.slice(0, 6),
        questionSlugs:
          family === "company" ? nineQuestions.slice(0, 6) : nineQuestions,
      });
      mocks.roadmap.mockResolvedValue({ ...roadmap, root: branch(9) });
      mocks.company.mockResolvedValue({
        ...company,
        interviewProcess: [
          ...company.interviewProcess,
          { name: "Synthetic follow-up" },
        ],
        relatedQuestions: nineQuestions.map((slug) => ({ slug })),
      });
      expect(
        await readDirectoryPage(family, `plus-one-${family}`),
      ).not.toBeNull();
    }
  });

  it.each([
    ["missing record", [], undefined, "best"],
    ["malformed editorial", [{ ...record, editorial: {} }], undefined, "best"],
    [
      "future review",
      [
        {
          ...record,
          editorial: { ...editorial, reviewedAt: "2026-09-28T00:00:00.000Z" },
        },
      ],
      undefined,
      "best",
    ],
  ] as const)("guards %s", async (_name, rows, duplicates, family) => {
    mocks.selections.push([...rows]);
    if (duplicates) mocks.selections.push(duplicates);
    expect(await readDirectoryPage(family, "guarded")).toBeNull();
  });

  it("guards duplicate English answers", async () => {
    stage({}, [{ editorial }, { editorial }]);
    expect(await readDirectoryPage("best", "duplicate")).toBeNull();
  });

  it("treats known missing selected entities as absent and propagates unknown failures", async () => {
    stage();
    mocks.listing.mockRejectedValue(new mocks.ListingError("NOT_FOUND"));
    mocks.question.mockRejectedValue(new mocks.EditorialError("NOT_FOUND"));
    mocks.roadmap.mockRejectedValue(new mocks.RoadmapError("NOT_FOUND"));
    mocks.company.mockRejectedValue(new mocks.EditorialError("NOT_FOUND"));
    expect(await readDirectoryPage("best", "missing-selected")).toBeNull();

    stage();
    mocks.listing.mockRejectedValue(new mocks.ListingError("BAD_REQUEST"));
    await expect(readDirectoryPage("best", "broken-selected")).rejects.toThrow(
      "BAD_REQUEST",
    );
  });

  it.each([
    [
      "best listing minimum",
      "best",
      { listingSlugs: editorial.listingSlugs.slice(0, 7) },
    ],
    [
      "role listing minimum",
      "role",
      { listingSlugs: editorial.listingSlugs.slice(0, 4) },
    ],
    [
      "topic listing minimum",
      "topic",
      { listingSlugs: editorial.listingSlugs.slice(0, 2) },
    ],
    [
      "company listing minimum",
      "company",
      { listingSlugs: editorial.listingSlugs.slice(0, 2) },
    ],
    [
      "language listing minimum",
      "language",
      { listingSlugs: editorial.listingSlugs.slice(0, 4) },
    ],
    [
      "topic question minimum",
      "topic",
      { questionSlugs: editorial.questionSlugs.slice(0, 7) },
    ],
    [
      "language question minimum",
      "language",
      { questionSlugs: editorial.questionSlugs.slice(0, 7) },
    ],
  ] as const)("guards %s", async (_name, family, override) => {
    stage(override);
    expect(await readDirectoryPage(family, "thin")).toBeNull();
  });

  it("guards best-page type and attribution diversity independently", async () => {
    stage();
    mocks.listing.mockImplementation((_db, slug: string) =>
      Promise.resolve({
        ...listing(Number(slug.split("-").at(-1))),
        type: "book",
      }),
    );
    expect(await readDirectoryPage("best", "same-type")).toBeNull();
    stage();
    mocks.listing.mockImplementation((_db, slug: string) =>
      Promise.resolve({
        ...listing(Number(slug.split("-").at(-1))),
        attribution: { party: "same" },
      }),
    );
    expect(await readDirectoryPage("best", "same-party")).toBeNull();
  });

  it("guards role structure and permanently link-only roadmaps", async () => {
    stage();
    mocks.roadmap.mockResolvedValue(null);
    expect(await readDirectoryPage("role", "no-roadmap")).toBeNull();
    stage();
    mocks.roadmap.mockResolvedValue({ ...roadmap, root: branch(7) });
    expect(await readDirectoryPage("role", "short-roadmap")).toBeNull();
    stage();
    mocks.roadmap.mockResolvedValue(roadmap);
    mocks.linkOnly.mockReturnValue(true);
    expect(await readDirectoryPage("role", "link-only-roadmap")).toBeNull();
  });

  it("guards every company association requirement", async () => {
    for (const value of [
      null,
      { ...company, interviewProcess: [] },
      { ...company, relatedQuestions: [] },
    ]) {
      stage(
        value === company
          ? { questionSlugs: editorial.questionSlugs.slice(0, 4) }
          : {},
      );
      mocks.company.mockResolvedValue(value);
      expect(await readDirectoryPage("company", "thin-company")).toBeNull();
    }
    stage({ questionSlugs: editorial.questionSlugs.slice(0, 4) });
    mocks.company.mockResolvedValue(company);
    expect(await readDirectoryPage("company", "few-questions")).toBeNull();
  });

  it("invalidates the shared tag and fails closed when revision evidence is absent", async () => {
    invalidateDirectoryPages();
    expect(mocks.revalidateTag).toHaveBeenCalledWith(DIRECTORY_CACHE_TAG);
    mocks.revision = [];
    await expect(readDirectoryPage("best", "missing-revision")).rejects.toThrow(
      "Missing directory revision",
    );
  });

  it("indexes only valid known families, including a batch after the first eight", async () => {
    const rows = [
      { family: "unknown", slug: "ignored" },
      ...Array.from({ length: 9 }, (_, index) => ({
        family: "best",
        slug: `page-${index}`,
      })),
    ];
    mocks.selections.push(rows);
    for (let index = 0; index < 7; index += 1) {
      mocks.selections.push([{ ...record, editorial }]);
    }
    for (let index = 0; index < 7; index += 1) {
      mocks.selections.push([{ count: 1 }]);
    }
    mocks.selections.push(
      [{ ...record, editorial }],
      [{ ...record, editorial }],
      [{ count: 1 }],
      [{ count: 1 }],
    );
    const pages = await directoryIndex();
    expect(pages).toHaveLength(9);
    expect(pages.map((page) => page.slug)).toEqual(
      Array.from({ length: 9 }, (_, index) => `page-${index}`),
    );
  });

  it("returns an empty index without reading a revision", async () => {
    mocks.selections.push([]);
    expect(await directoryIndex()).toEqual([]);
  });
});

describe("directory request guard", () => {
  it("ignores null and unrelated paths", async () => {
    await expect(guardDirectoryRequest(null)).resolves.toBeUndefined();
    await expect(guardDirectoryRequest("/en/browse")).resolves.toBeUndefined();
  });

  it("lets the company AI-policy index through without a slug lookup", async () => {
    // Prompt 61 P4.2: this was resolved as company slug "ai-policies" and 404'd.
    // A queued empty result would make any slug lookup 404.
    mocks.selections.push([]);
    await expect(
      guardDirectoryRequest("/ar/companies/ai-policies?policy=unknown"),
    ).resolves.toBeUndefined();
    expect(mocks.selections).toHaveLength(1);
    mocks.selections.length = 0;
    // A real company slug is still checked.
    mocks.selections.push([]);
    await expect(
      guardDirectoryRequest("/en/companies/ai-policy"),
    ).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("404s malformed and missing pages and accepts a qualified page", async () => {
    await expect(guardDirectoryRequest("/en/best/%E0%A4%A")).rejects.toThrow(
      "NEXT_NOT_FOUND",
    );
    mocks.selections.push([]);
    await expect(
      guardDirectoryRequest("/ar/topics/missing?source=test"),
    ).rejects.toThrow("NEXT_NOT_FOUND");
    stage();
    await expect(
      guardDirectoryRequest("/en/best/qualified/"),
    ).resolves.toBeUndefined();
  });

  it("keeps an approved roadmap without a role page reachable at its own slug", async () => {
    // Prompt 61 P1.1: this used to 404, so the roadmap had no public URL.
    mocks.selections.push([]);
    await expect(
      guardDirectoryRequest("/en/roadmaps/approved-roadmap"),
    ).resolves.toBeUndefined();
    expect(mocks.roadmap).toHaveBeenLastCalledWith(
      expect.anything(),
      "approved-roadmap",
    );
    // A missing, unapproved or permanently link-only roadmap still 404s.
    mocks.selections.push([]);
    mocks.roadmap.mockRejectedValueOnce(new mocks.RoadmapError("NOT_FOUND"));
    await expect(
      guardDirectoryRequest("/en/roadmaps/pending-roadmap"),
    ).rejects.toThrow("NEXT_NOT_FOUND");
    mocks.selections.push([]);
    mocks.linkOnly.mockReturnValue(true);
    await expect(
      guardDirectoryRequest("/en/roadmaps/link-only-roadmap"),
    ).rejects.toThrow("NEXT_NOT_FOUND");
    // Other families never fall back to a roadmap.
    mocks.linkOnly.mockReturnValue(false);
    mocks.selections.push([]);
    await expect(
      guardDirectoryRequest("/en/topics/approved-roadmap"),
    ).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("serves the roadmap fallback read with serialized dates", async () => {
    const fallback = await readRoadmapFallback("approved-roadmap");
    expect(fallback).toMatchObject({
      lastSynced: "2026-09-26T13:00:00.000Z",
      updatedAt: "2026-09-26T15:00:00.000Z",
    });
    mocks.roadmap.mockResolvedValue({ ...roadmap, lastSynced: null });
    expect((await readRoadmapFallback("original"))?.lastSynced).toBeNull();
    mocks.roadmap.mockRejectedValueOnce(new Error("database offline"));
    await expect(readRoadmapFallback("broken")).rejects.toThrow(
      "database offline",
    );
  });
});
