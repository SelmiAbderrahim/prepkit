import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Content-depth program (2026-12-09): PrepKit original practice question
 * routes. The detail page is indexable and always labeled; filtered index
 * views are `noindex, follow` with the canonical on the unfiltered index.
 */
const mocks = vi.hoisted(() => ({
  question: vi.fn(),
  related: vi.fn(),
  list: vi.fn(),
  facets: vi.fn(),
  index: vi.fn(),
  steps: vi.fn(),
  roadmapIndex: vi.fn(),
}));

vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  cache: <T extends (...args: never[]) => unknown>(fn: T) => fn,
}));
vi.mock("next-intl/server", () => ({
  setRequestLocale: vi.fn(),
  getTranslations: async ({ namespace }: { namespace: string }) =>
    Object.assign(
      (key: string, values?: Record<string, unknown>) =>
        `${namespace}.${key}${values ? ` ${JSON.stringify(values)}` : ""}`,
      {
        rich: (key: string, values: Record<string, () => React.ReactNode>) => (
          <>
            {`${namespace}.${key} `}
            {Object.values(values).map((render, index) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: fixed order
              <span key={index}>{render()}</span>
            ))}
          </>
        ),
      },
    ),
}));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));
vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    prefetch: _prefetch,
    ...props
  }: React.AnchorHTMLAttributes<HTMLAnchorElement> & {
    href: string;
    prefetch?: boolean;
  }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));
vi.mock("@/server/prepkit/original-questions", () => ({
  readOriginalQuestion: mocks.question,
  readRelatedOriginalQuestions: mocks.related,
  readOriginalQuestionList: mocks.list,
  readOriginalQuestionFacets: mocks.facets,
}));
vi.mock("@/server/db/client", () => ({ db: {} }));
vi.mock("@/server/prepkit/roadmap-pages", () => ({
  readRoadmapIndex: mocks.roadmapIndex,
}));
vi.mock("@/server/prepkit/roadmaps", () => ({
  practiceQuestionSteps: mocks.steps,
}));
vi.mock("@/server/prepkit/directory-pages", () => ({
  directoryIndex: mocks.index,
}));

import DetailPage, { generateMetadata as detailMetadata } from "./[slug]/page";
import IndexPage, { generateMetadata as indexMetadata } from "./page";

/** Resolve async server components before rendering. */
async function resolve(node: React.ReactNode): Promise<React.ReactNode> {
  if (Array.isArray(node)) return Promise.all(node.map(resolve));
  if (!React.isValidElement(node)) return node;
  if (typeof node.type === "function") {
    const component = node.type as (
      props: unknown,
    ) => React.ReactNode | Promise<React.ReactNode>;
    return resolve(await component(node.props));
  }
  const props = node.props as { children?: React.ReactNode };
  return React.cloneElement(node, {}, await resolve(props.children));
}
async function html(node: React.ReactNode) {
  return renderToStaticMarkup((await resolve(node)) as React.ReactElement);
}

const copy = (locale: string) => ({
  title: `Diagnose a channel deadlock ${locale}`,
  prompt: `A Go service hangs under load in ${locale}. Explain how you would find the blocked goroutines and fix the deadlock.`,
  hints: ["Look at who sends and who receives.", "Check unbuffered channels."],
  goodAnswerOutline: [
    "Takes a goroutine dump.",
    "Finds the circular wait.",
    "Proposes a fix and a test.",
  ],
  pitfalls: ["Adds a buffer and calls it done.", "Ignores context cancel."],
  followUps: ["How would you prevent this in review?"],
});
const question = {
  id: "oq-1",
  slug: "go-channel-deadlock",
  kind: "language",
  topicId: "concurrency",
  patternId: null,
  languageId: "go",
  roleIds: ["backend-engineer"],
  difficulty: "medium",
  snippet: { language: "go", code: "ch := make(chan int)\nch <- 1\n" },
  copies: Object.fromEntries(
    ["en", "es", "fr", "de", "ar", "ru", "zh", "ja"].map((l) => [l, copy(l)]),
  ),
  reviewedAt: "2026-12-09T00:00:00.000Z",
  license: "prepkit-original",
  version: 1,
  updatedAt: "2026-12-09T12:00:00.000Z",
};
const summary = (slug: string, topicId: string, languageId: string | null) => ({
  id: slug,
  slug,
  kind: "concept",
  topicId,
  patternId: null,
  languageId,
  difficulty: "easy",
  titles: { en: `Title ${slug}`, ar: `عنوان ${slug}` },
  reviewedAt: "2026-12-09T00:00:00.000Z",
  updatedAt: "2026-12-09T00:00:00.000Z",
});
const detailProps = (slug = question.slug, locale = "en") => ({
  params: Promise.resolve({ locale, slug }),
});
const indexProps = (query: Record<string, string> = {}, locale = "en") => ({
  params: Promise.resolve({ locale }),
  searchParams: Promise.resolve(query),
});

beforeEach(() => {
  vi.clearAllMocks();
  mocks.steps.mockResolvedValue([]);
  mocks.roadmapIndex.mockResolvedValue({
    items: [{ slug: "backend-interview-prep", href: "/roadmaps/backend" }],
  });
  mocks.question.mockImplementation(async (slug: string) =>
    slug === question.slug ? question : null,
  );
  mocks.related.mockResolvedValue([
    summary("go-select-leak", "concurrency", "go"),
  ]);
  mocks.index.mockResolvedValue([
    {
      family: "language",
      slug: "go",
      editorial: { copies: { en: { title: "Go interview guide" } } },
    },
    {
      family: "company",
      slug: "acme",
      editorial: { copies: { en: { title: "Acme" } } },
    },
  ]);
  mocks.facets.mockResolvedValue({
    total: 3,
    updatedAt: "2026-12-09T00:00:00.000Z",
    topics: [
      { id: "concurrency", count: 2 },
      { id: "trees", count: 1 },
    ],
    languages: [{ id: "go", count: 2 }],
    kinds: [{ id: "concept", count: 3 }],
    difficulties: [{ id: "easy", count: 3 }],
  });
  mocks.list.mockResolvedValue({
    items: [
      summary("conc-general", "concurrency", null),
      summary("conc-go", "concurrency", "go"),
      summary("trees-one", "trees", null),
    ],
    total: 3,
    page: 1,
    pageSize: 60,
    pageCount: 1,
  });
});

describe("practice question detail", () => {
  it("is indexable with a self canonical, hreflang and a unique description", async () => {
    const metadata = await detailMetadata(detailProps());
    expect(metadata.robots).toEqual({ index: true, follow: true });
    expect(metadata.alternates?.canonical).toBe(
      "/en/questions/practice/go-channel-deadlock",
    );
    expect(Object.keys(metadata.alternates?.languages ?? {})).toEqual(
      expect.arrayContaining(["en", "ar", "x-default"]),
    );
    expect(String(metadata.description)).toContain("A Go service hangs");
    await expect(detailMetadata(detailProps("missing"))).rejects.toThrow(
      "NEXT_NOT_FOUND",
    );
  });

  it("renders the label, chips, LTR snippet, progressive hints and JSON-LD", async () => {
    mocks.steps.mockResolvedValueOnce([
      {
        roadmapSlug: "backend-interview-prep",
        roadmapTitle: "Backend engineer interview preparation",
        nodeId: "64000000-0000-4000-8000-000000000001",
        stepTitle: "Concurrency and operating systems",
      },
      {
        roadmapSlug: "no-public-url",
        roadmapTitle: "Hidden roadmap",
        nodeId: "64000000-0000-4000-8000-000000000002",
        stepTitle: "Hidden step",
      },
    ]);
    const page = await html(await DetailPage(detailProps()));
    // Prompt 64 P1-2: back links to every roadmap step that uses it.
    expect(page).toContain("prepkit.originalQuestions.detail.roadmapsHeading");
    expect(page).toContain(
      'href="/en/roadmaps/backend#roadmap-node-64000000-0000-4000-8000-000000000001"',
    );
    expect(page).toContain("Concurrency and operating systems");
    expect(page).not.toContain("Hidden step");
    expect(page).toContain("prepkit.originalQuestions.label");
    expect(page).toContain("<h1");
    expect(page).toContain("Diagnose a channel deadlock en");
    expect(page).toContain("prepkit.originalQuestions.kinds.language");
    expect(page).toContain("prepkit.registries.languages.go");
    expect(page).toContain("prepkit.originalQuestions.difficultyEstimate");
    expect(page).toMatch(/<pre dir="ltr" lang="en" translate="no"/);
    // Two hints plus the folded sample outline (prompt 64 P1-1).
    expect(page.match(/<details/g)).toHaveLength(3);
    expect(page).toMatch(/<details[^>]*data-sample-outline/);
    expect(page).toContain("prepkit.originalQuestions.detail.outlineShow");
    // One click starts the interviewer on this exact question.
    expect(page).toMatch(
      /data-practice-question="[^"]+"[^>]*href="\/[a-z]{2}\/member\/interviews\?mode=technical&amp;question=[^"]+"|href="\/[a-z]{2}\/member\/interviews\?mode=technical&amp;question=[^"]+"[^>]*data-practice-question/,
    );
    expect(page).toContain("prepkit.originalQuestions.detail.practiceCta");
    expect(page).toContain("Takes a goroutine dump.");
    expect(page).toContain("Ignores context cancel.");
    expect(page).toContain("How would you prevent this in review?");
    expect(page).toContain('"@type":"BreadcrumbList"');
    expect(page).toContain('"@type":"LearningResource"');
    expect(page).toContain(
      '"url":"http://localhost:3000/en/questions/practice/go-channel-deadlock"',
    );
    expect(page).toContain('href="/en/questions/practice/go-select-leak"');
    expect(page).toContain('href="/en/languages/go"');
    expect(page).not.toContain("/companies/acme");
    expect(page).toContain('href="/en/questions/practice?topic=concurrency"');
  });

  it("renders the localized copy in Arabic", async () => {
    const page = await html(await DetailPage(detailProps(question.slug, "ar")));
    expect(page).toContain("Diagnose a channel deadlock ar");
    expect(page).toContain('"inLanguage":"ar"');
  });
});

describe("practice question index", () => {
  it("indexes only the unfiltered first page of a non-empty index", async () => {
    const indexed = await indexMetadata(indexProps());
    expect(indexed.robots).toEqual({ index: true, follow: true });
    expect(indexed.alternates?.canonical).toBe("/en/questions/practice");
    const queries: Record<string, string>[] = [
      { topic: "trees" },
      { language: "go" },
      { kind: "concept" },
      { difficulty: "easy" },
      { page: "2" },
      { topic: "<script>" },
    ];
    for (const query of queries) {
      const metadata = await indexMetadata(indexProps(query));
      expect(metadata.robots).toMatchObject({ index: false, follow: true });
      expect(metadata.alternates?.canonical).toBe("/en/questions/practice");
    }
    mocks.facets.mockResolvedValue({
      total: 0,
      updatedAt: null,
      topics: [],
      languages: [],
      kinds: [],
      difficulties: [],
    });
    expect((await indexMetadata(indexProps())).robots).toMatchObject({
      index: false,
    });
  });

  it("groups by topic and language with filter chips as links", async () => {
    const page = await html(
      await IndexPage(indexProps({ topic: "concurrency" })),
    );
    expect(page).toContain("prepkit.originalQuestions.label");
    expect(page).toContain("prepkit.registries.topics.concurrency");
    expect(page).toContain("prepkit.originalQuestions.index.anyLanguage");
    expect(page).toContain('href="/en/questions/practice?topic=trees"');
    expect(page).toContain(
      'href="/en/questions/practice?topic=concurrency&amp;language=go"',
    );
    expect(page).toMatch(
      /aria-current="page"[^>]*>prepkit\.originalQuestions\.index\.option/,
    );
    expect(page).toContain('href="/en/questions/practice/conc-go"');
    expect(mocks.list).toHaveBeenCalledWith({ topic: "concurrency", page: 1 });
    // Filtered views do not publish an ItemList.
    expect(page).not.toContain('"@type":"ItemList"');
    const unfiltered = await html(await IndexPage(indexProps()));
    expect(unfiltered).toContain('"@type":"ItemList"');
  });

  it("drops unknown filters with a notice and shows the error state", async () => {
    const page = await html(await IndexPage(indexProps({ topic: "<script>" })));
    expect(page).toContain("prepkit.originalQuestions.index.ignoredNotice");
    expect(page).not.toContain("&lt;script&gt;");
    mocks.list.mockRejectedValue(new Error("db down"));
    const failed = await html(await IndexPage(indexProps()));
    expect(failed).toContain("prepkit.originalQuestions.index.errorTitle");
  });
});
