import { render, screen, within } from "@testing-library/react";
import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Prompt 61 P2.3: the public question index. Before prompt 61 only
 * `/questions/[slug]` existed, so this module did not resolve.
 */
const mocks = vi.hoisted(() => ({
  facets: vi.fn(),
  catalog: vi.fn(),
  practiceTotal: 0,
}));

// Content-depth (2026-12-09): the PrepKit practice question intro block.
vi.mock("@/server/prepkit/original-questions", () => ({
  readOriginalQuestionFacets: async () => ({ total: mocks.practiceTotal }),
}));

vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  cache: <T extends (...args: never[]) => unknown>(fn: T) => fn,
}));
vi.mock("next-intl/server", () => ({
  setRequestLocale: vi.fn(),
  getTranslations:
    async ({ namespace }: { namespace: string }) =>
    (key: string, values?: Record<string, unknown>) =>
      `${namespace}.${key}${values ? ` ${JSON.stringify(values)}` : ""}`,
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
vi.mock("@/lib/trpc/server-caller", () => ({
  createTRPCApi: async () => ({
    companyQuestions: {
      questionFacets: mocks.facets,
      questionCatalog: mocks.catalog,
    },
  }),
}));
vi.mock("@/components/prepkit/detail/member-boundary", () => ({
  MemberActionsBoundary: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
}));
vi.mock("@/components/prepkit/detail/favorite-toggle", () => ({
  FavoriteToggle: ({
    targetType,
    targetId,
    title,
  }: { targetType: string; targetId: string; title: string }) => (
    <button type="button" data-target={`${targetType}:${targetId}`}>
      save:{title}
    </button>
  ),
}));
vi.mock("@/components/prepkit/questions/random-question", () => ({
  RandomQuestion: ({
    filters,
    labels,
  }: { filters: Record<string, string>; labels: Record<string, string> }) => (
    <div data-testid="random" data-filters={JSON.stringify(filters)}>
      {labels.action}
    </div>
  ),
}));
vi.mock("@/components/prepkit/attribution-footer", () => ({
  AttributionFooter: ({
    source,
  }: { source: { party: string; license: string | null } }) => (
    <footer data-testid="attribution">
      {source.party}:{source.license}
    </footer>
  ),
}));
vi.mock("@/components/prepkit/notices", () => ({
  LicenseNotice: ({ license }: { license: string }) => (
    <aside data-testid="share-alike">{license}</aside>
  ),
  SourceLanguageNotice: () => <aside data-testid="source-language" />,
}));

import QuestionIndexPage, { generateMetadata } from "./page";

/** Resolve async server components before render. */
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

const question = (slug: string, overrides: Record<string, unknown> = {}) => ({
  id: `id-${slug}`,
  slug,
  title: `Synthetic ${slug}`,
  topicId: "arrays",
  patternId: "two-pointers",
  difficulty: "medium",
  mode: "technical",
  externalUrl: `https://example.invalid/${slug}`,
  license: "mit",
  sourceRepo: "tech-interview-handbook",
  sourceCommit: "d".repeat(40),
  lastSynced: "2026-09-25T12:00:00.000Z",
  attribution: {
    sourceUrl: `https://example.invalid/source/${slug}`,
    party: "Synthetic Publisher",
    notice: null,
    licenseSnapshotHash: null,
    acquisitionMethod: "manual",
    contentHash: null,
    modificationNote: "Fixture.",
    section: "directory",
  },
  listMemberships: [],
  companies: [],
  ...overrides,
});

const facets = {
  total: 3,
  updatedAt: "2026-10-01T00:00:00.000Z",
  topics: [
    { id: "arrays", count: 2 },
    { id: "ai-coding", count: 1 },
  ],
  difficulties: [{ id: "medium", count: 3 }],
  companies: [{ slug: "evidence-co", name: "Evidence Co", count: 1 }],
  modes: [
    { id: "technical", count: 2 },
    { id: "behavioral", count: 0 },
    { id: "system_design", count: 0 },
    { id: "genai", count: 0 },
  ],
};

const props = (query: Record<string, string | string[] | undefined> = {}) => ({
  params: Promise.resolve({ locale: "en" }),
  searchParams: Promise.resolve(query),
});

async function renderPage(
  query: Record<string, string | string[] | undefined> = {},
) {
  return render(
    (await resolve(
      await QuestionIndexPage(props(query)),
    )) as React.ReactElement,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.facets.mockResolvedValue(facets);
  mocks.catalog.mockResolvedValue({
    items: [
      question("two-sum", {
        companies: [{ slug: "evidence-co", name: "Evidence Co" }],
      }),
      question("policy-note", {
        topicId: "ai-coding",
        mode: null,
        license: "cc-by-sa-4.0",
      }),
    ],
    total: 30,
    page: 1,
    pageSize: 24,
    pageCount: 2,
  });
});

describe("public question index", () => {
  it("indexes only the unfiltered first page of a non-empty catalog", async () => {
    const indexed = await generateMetadata(props());
    expect(indexed.robots).toEqual({ index: true, follow: true });
    expect(indexed.alternates?.canonical).toBe("/en/questions");
    expect(indexed.title).toEqual({
      absolute: "prepkit.questions.metaTitle · PrepKit",
    });
    for (const query of [
      { mode: "technical" },
      { page: "2" },
      { topic: "<script>" },
    ]) {
      const metadata = await generateMetadata(props(query));
      expect(metadata.robots).toMatchObject({ index: false, follow: true });
      expect(metadata.alternates?.canonical).toBe("/en/questions");
    }
    mocks.facets.mockResolvedValue({ ...facets, total: 0 });
    expect((await generateMetadata(props())).robots).toMatchObject({
      index: false,
    });
    mocks.facets.mockRejectedValue(new Error("db down"));
    expect((await generateMetadata(props())).robots).toMatchObject({
      index: false,
    });
  });

  it("links PrepKit practice questions with their label only while any are published", async () => {
    mocks.practiceTotal = 0;
    const empty = await renderPage();
    expect(
      screen.queryByText("prepkit.originalQuestions.questionsIntro.heading"),
    ).toBeNull();
    empty.unmount();
    mocks.practiceTotal = 3;
    await renderPage();
    expect(
      screen.getByRole("heading", {
        name: "prepkit.originalQuestions.questionsIntro.heading",
      }),
    ).toBeVisible();
    expect(screen.getByText("prepkit.originalQuestions.label")).toBeVisible();
    expect(
      screen.getByRole("link", {
        name: "prepkit.originalQuestions.questionsIntro.action",
      }),
    ).toHaveAttribute("href", "/en/questions/practice");
    mocks.practiceTotal = 0;
  });

  it("renders SSR cards with chips, evidence companies, attribution, Save and Practice this", async () => {
    await renderPage();
    expect(
      screen.getByRole("heading", {
        level: 1,
        name: "prepkit.questions.heading",
      }),
    ).toBeVisible();
    const cards = screen.getAllByRole("article");
    expect(cards).toHaveLength(2);
    const first = within(cards[0] as HTMLElement);
    expect(
      first.getByRole("link", { name: "Synthetic two-sum" }),
    ).toHaveAttribute("href", "/en/questions/two-sum");
    expect(first.getByText("prepkit.registries.topics.arrays")).toBeVisible();
    expect(
      first.getByText("prepkit.registries.difficultyLevels.medium"),
    ).toBeVisible();
    expect(first.getByText("prepkit.interview.modes.technical")).toBeVisible();
    expect(first.getByText("Evidence Co")).toBeVisible();
    expect(first.getByTestId("attribution")).toHaveTextContent(
      "Synthetic Publisher:mit",
    );
    expect(first.getByRole("button", { name: /save:/ })).toHaveAttribute(
      "data-target",
      "question:id-two-sum",
    );
    expect(
      first.getByRole("link", { name: /prepkit.questions.card.practice/ }),
    ).toHaveAttribute(
      "href",
      "/en/member/interviews?mode=technical&question=two-sum",
    );
    const second = within(cards[1] as HTMLElement);
    expect(second.getByText("prepkit.questions.card.noMode")).toBeVisible();
    expect(second.getByTestId("share-alike")).toHaveTextContent("cc-by-sa-4.0");
    expect(
      second.getByRole("link", { name: /prepkit.questions.card.practice/ }),
    ).toHaveAttribute("href", "/en/member/interviews?question=policy-note");
    expect(screen.getByTestId("random")).toHaveAttribute("data-filters", "{}");
    expect(
      screen.getByRole("navigation", {
        name: "prepkit.questions.pagination.label",
      }),
    ).toBeVisible();
    expect(
      screen.getByRole("link", { name: "prepkit.questions.pagination.next" }),
    ).toHaveAttribute("href", "/en/questions?page=2");
    expect(
      screen.queryByRole("link", {
        name: "prepkit.questions.pagination.previous",
      }),
    ).toBeNull();
  });

  it("passes only validated filters and explains dropped ones without echoing them", async () => {
    mocks.catalog.mockResolvedValue({
      items: [question("two-sum")],
      total: 30,
      page: 2,
      pageSize: 24,
      pageCount: 2,
    });
    await renderPage({
      mode: "technical",
      topic: "arrays",
      difficulty: "medium",
      company: "evidence-co",
      page: "2",
    });
    expect(mocks.catalog).toHaveBeenCalledWith({
      mode: "technical",
      topic: "arrays",
      difficulty: "medium",
      company: "evidence-co",
      page: 2,
    });
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.getByLabelText("prepkit.questions.filters.mode")).toHaveValue(
      "technical",
    );
    expect(
      screen.getByRole("link", { name: "prepkit.questions.filters.clear" }),
    ).toHaveAttribute("href", "/en/questions");
    expect(
      screen.getByRole("link", {
        name: "prepkit.questions.pagination.previous",
      }),
    ).toHaveAttribute(
      "href",
      "/en/questions?mode=technical&company=evidence-co&difficulty=medium&topic=arrays",
    );
  });

  it("drops malicious values and a company without reviewed evidence", async () => {
    const view = await renderPage({
      mode: "<img src=x onerror=alert(1)>",
      topic: ["arrays", "graphs"],
      company: "unknown-co",
      page: "99999",
    });
    expect(mocks.catalog).toHaveBeenCalledWith({ page: 1 });
    expect(screen.getByRole("status")).toHaveTextContent(
      "prepkit.questions.ignoredNotice",
    );
    expect(view.container.innerHTML).not.toContain("onerror");
    expect(view.container.innerHTML).not.toContain("unknown-co");
  });

  it("renders empty, no-match, past-end and error states", async () => {
    mocks.facets.mockResolvedValue({ ...facets, total: 0 });
    let view = await renderPage();
    expect(screen.getByText("prepkit.questions.emptyTitle")).toBeVisible();
    expect(
      screen.getByRole("link", { name: "prepkit.questions.emptyAction" }),
    ).toHaveAttribute("href", "/en/search");
    view.unmount();

    mocks.facets.mockResolvedValue(facets);
    mocks.catalog.mockResolvedValue({
      items: [],
      total: 0,
      page: 1,
      pageSize: 24,
      pageCount: 0,
    });
    view = await renderPage({ mode: "genai" });
    expect(screen.getByText("prepkit.questions.noMatchTitle")).toBeVisible();
    view.unmount();

    mocks.catalog.mockResolvedValue({
      items: [],
      total: 3,
      page: 5,
      pageSize: 24,
      pageCount: 1,
    });
    view = await renderPage({ page: "5", difficulty: "medium" });
    expect(screen.getByText("prepkit.questions.pastEndTitle")).toBeVisible();
    expect(
      screen.getByRole("link", { name: "prepkit.questions.pastEndAction" }),
    ).toHaveAttribute("href", "/en/questions?difficulty=medium");
    view.unmount();

    mocks.catalog.mockRejectedValue(new Error("relation secret"));
    view = await renderPage();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "prepkit.questions.errorTitle",
    );
    expect(view.container.innerHTML).not.toContain("secret");
  });
});
