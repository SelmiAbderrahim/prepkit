import { render, screen, within } from "@testing-library/react";
import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Prompt 61 P1.1/P1.4: the roadmap index route and the roadmap fallback on
 * the existing `/roadmaps/[slug]` detail route. Before prompt 61 the index
 * module did not exist and an approved roadmap without a qualified role
 * directory page had no public URL.
 */
const mocks = vi.hoisted(() => ({
  index: vi.fn(),
  page: vi.fn(),
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
  redirect: vi.fn((path: string) => {
    throw new Error(`NEXT_REDIRECT:${path}`);
  }),
}));

vi.mock("next-intl/server", () => ({
  setRequestLocale: vi.fn(),
  getTranslations:
    async ({ namespace }: { namespace: string }) =>
    (key: string, values?: Record<string, unknown>) =>
      `${namespace}.${key}${values ? ` ${JSON.stringify(values)}` : ""}`,
}));
vi.mock("next/navigation", () => ({
  notFound: mocks.notFound,
  permanentRedirect: mocks.redirect,
}));
vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...props
  }: React.AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));
vi.mock("@/server/prepkit/roadmap-pages", () => ({
  readRoadmapIndex: mocks.index,
  readRoadmapPage: mocks.page,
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

import RoadmapIndexPage, {
  generateMetadata as indexMetadata,
  revalidate,
} from "./page";

/** Resolve async server components (the real roadmap card) before render. */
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

const derived = {
  id: "11111111-1111-4111-8111-111111111111",
  slug: "data-engineering-roadmap",
  title: "Data Engineering roadmap",
  description: "Derived roadmap fixture with attribution.",
  roleId: "data-engineer",
  topicId: null,
  origin: "derived" as const,
  license: "mit",
  sourceRepo: "data-engineering-roadmap",
  sourceCommit: "7dc77bcf09905298402b58f6dee83e7926058a47",
  lastSynced: "2026-09-26T00:00:00.000Z",
  attribution: {
    party: "data-burst",
    sourceUrl: "https://github.com/data-burst/data-engineering-roadmap",
    modificationNote: "Titles only.",
  },
  nodeCount: 42,
  stepCount: 41,
  href: "/roadmaps/data-engineering-roadmap",
};
const referenced = {
  ...derived,
  id: "22222222-2222-4222-8222-222222222222",
  slug: "backend-path",
  title: "Backend path",
  origin: "original" as const,
  license: null,
  sourceRepo: null,
  sourceCommit: null,
  lastSynced: null,
  attribution: {},
  nodeCount: 9,
  stepCount: 8,
  roleId: "backend-engineer",
  topicId: "system-design",
  href: "/roadmaps/backend-engineer",
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.index.mockResolvedValue({ items: [derived, referenced] });
});

describe("roadmap index route", () => {
  it("revalidates like the other directory routes", () => {
    expect(revalidate).toBe(60);
  });

  it("lists approved roadmaps with a working link, facts, attribution and Save", async () => {
    render(
      await resolve(
        await RoadmapIndexPage({ params: Promise.resolve({ locale: "en" }) }),
      ),
    );
    expect(
      screen.getByRole("heading", { level: 1, name: /roadmaps\.heading/ }),
    ).toBeVisible();
    const cards = screen.getAllByRole("article");
    expect(cards).toHaveLength(2);
    // An unreferenced roadmap links to its own slug; a referenced one to
    // the role directory page that embeds it.
    expect(
      within(cards[0]!).getByRole("link", { name: derived.title }),
    ).toHaveAttribute("href", "/en/roadmaps/data-engineering-roadmap");
    expect(
      within(cards[1]!).getByRole("link", { name: referenced.title }),
    ).toHaveAttribute("href", "/en/roadmaps/backend-engineer");
    expect(within(cards[0]!).getByText(/"count":41/)).toBeVisible();
    expect(within(cards[0]!).getByTestId("attribution")).toHaveTextContent(
      "data-burst:mit",
    );
    expect(within(cards[1]!).queryByTestId("attribution")).toBeNull();
    expect(within(cards[1]!).getByText(/originValues\.original/)).toBeVisible();
    expect(
      within(cards[0]!).getByRole("button", { name: /save:/ }),
    ).toHaveAttribute("data-target", `roadmap:${derived.id}`);
  });

  it("keeps a share-alike roadmap's license notice on its card", async () => {
    mocks.index.mockResolvedValue({
      items: [{ ...derived, license: "cc-by-sa-4.0" }],
    });
    render(
      await resolve(
        await RoadmapIndexPage({ params: Promise.resolve({ locale: "ar" }) }),
      ),
    );
    expect(screen.getByTestId("share-alike")).toHaveTextContent("cc-by-sa-4.0");
  });

  it("indexes a non-empty index with a self canonical and locale alternates", async () => {
    const metadata = await indexMetadata({
      params: Promise.resolve({ locale: "en" }),
    });
    expect(metadata.alternates?.canonical).toBe("/en/roadmaps");
    expect(Object.keys(metadata.alternates?.languages ?? {})).toEqual(
      expect.arrayContaining(["en", "ar", "ja", "x-default"]),
    );
    expect(metadata.robots).toMatchObject({ index: true, follow: true });
    expect(JSON.stringify(metadata.title)).toMatch(/roadmaps\.metaTitle/);
    expect(metadata.description).toMatch(/roadmaps\.metaDescription/);
  });

  it("renders a usable empty state and keeps an empty index out of search engines", async () => {
    mocks.index.mockResolvedValue({ items: [] });
    const metadata = await indexMetadata({
      params: Promise.resolve({ locale: "en" }),
    });
    expect(metadata.robots).toMatchObject({ index: false, follow: true });
    render(
      await resolve(
        await RoadmapIndexPage({ params: Promise.resolve({ locale: "en" }) }),
      ),
    );
    expect(screen.getByText(/roadmaps\.emptyTitle/)).toBeVisible();
    expect(
      screen.getByRole("link", { name: /roadmaps\.emptyAction/ }),
    ).toHaveAttribute("href", "/en/search");
  });

  it("renders the role hub intro, how-built note and an FAQ with FAQPage JSON-LD", async () => {
    const { container } = render(
      await resolve(
        await RoadmapIndexPage({ params: Promise.resolve({ locale: "en" }) }),
      ),
    );
    expect(
      screen.getByText(/^prepkit\.directory\.hubs\.role\.intro$/),
    ).toBeVisible();
    expect(
      screen.getByRole("heading", {
        level: 2,
        name: /directory\.hubs\.howBuilt\.title/,
      }),
    ).toBeVisible();
    expect(
      screen.getByRole("heading", {
        level: 2,
        name: /directory\.hubs\.faqTitle/,
      }),
    ).toBeVisible();
    // The publication threshold arguments reach the role answer.
    expect(
      screen.getByText(/role\.faq\.publishing\.answer .*"nodes":8/),
    ).toBeVisible();
    const types = Array.from(
      container.querySelectorAll('script[type="application/ld+json"]'),
      (node) => JSON.parse(node.textContent ?? "{}")["@type"],
    );
    expect(types).toContain("FAQPage");
  });

  it("omits the FAQ and FAQPage on an empty index and the guide note on a failed read", async () => {
    mocks.index.mockResolvedValue({ items: [] });
    const empty = render(
      await resolve(
        await RoadmapIndexPage({ params: Promise.resolve({ locale: "ar" }) }),
      ),
    );
    expect(screen.getByText(/directory\.hubs\.howBuilt\.title/)).toBeVisible();
    expect(screen.queryByText(/directory\.hubs\.faqTitle/)).toBeNull();
    expect(empty.container.innerHTML).not.toContain("FAQPage");
    empty.unmount();
    mocks.index.mockRejectedValue(new Error("database offline"));
    render(
      await resolve(
        await RoadmapIndexPage({ params: Promise.resolve({ locale: "en" }) }),
      ),
    );
    expect(screen.queryByText(/directory\.hubs\.howBuilt\.title/)).toBeNull();
  });

  it("renders a retry state when the index read fails", async () => {
    mocks.index.mockRejectedValue(new Error("database offline"));
    const metadata = await indexMetadata({
      params: Promise.resolve({ locale: "en" }),
    });
    expect(metadata.robots).toMatchObject({ index: false });
    render(
      await resolve(
        await RoadmapIndexPage({ params: Promise.resolve({ locale: "en" }) }),
      ),
    );
    expect(screen.getByText(/roadmaps\.errorTitle/)).toBeVisible();
    expect(
      screen.getByRole("link", { name: /roadmaps\.retry/ }),
    ).toHaveAttribute("href", "/en/roadmaps");
  });
});

vi.mock("@/components/prepkit/detail/roadmap-checklist", () => ({
  // Prompt 66: the checklist lays out the hero, the path intro and the
  // sections after the path; the stub keeps that order.
  RoadmapChecklist: ({
    roadmapId,
    root,
    hero,
    pathIntro,
    children,
  }: {
    roadmapId: string;
    root: { title: string };
    hero?: React.ReactNode;
    pathIntro?: React.ReactNode;
    children?: React.ReactNode;
  }) => (
    <div>
      {hero}
      <section data-testid="checklist" data-roadmap={roadmapId}>
        {root.title}
        {pathIntro}
      </section>
      {children}
    </div>
  ),
}));
vi.mock("@/components/prepkit/detail/roadmap-progress", () => ({
  ContinueButton: () => <button type="button">continue</button>,
  // Prompt 68: the path chips render the full-path labels on the server.
  PathChips: ({
    full,
    className,
  }: {
    full: { steps: string; hours: string | null };
    className: string;
  }) => (
    <>
      <li className={className} data-chip="steps">
        {full.steps}
      </li>
      {full.hours !== null ? (
        <li className={className} data-chip="hours">
          {full.hours}
        </li>
      ) : null}
    </>
  ),
}));
vi.mock("@/components/prepkit/detail/detail-parts", () => ({
  PracticeLink: ({
    target,
  }: {
    target: { kind: string; roleId: string | null; topicId: string | null };
  }) => (
    <a
      data-testid="practice"
      data-target={`${target.kind}:${target.roleId}:${target.topicId}`}
      href="/en/member/interviews"
    >
      practice
    </a>
  ),
}));
vi.mock("@/components/prepkit/detail/guest-sync-offer", () => ({
  GuestSyncOffer: () => null,
}));
vi.mock("@/components/prepkit/detail/report-entry", () => ({
  ReportEntry: ({
    targetType,
    targetId,
  }: { targetType: string; targetId: string }) => (
    <button
      type="button"
      data-testid="report"
      data-target={`${targetType}:${targetId}`}
    />
  ),
}));

const root = {
  id: "33333333-3333-4333-8333-333333333333",
  title: "Root step",
  position: 0,
  directAnswer: "Start here.",
  resources: [],
  children: [],
};
const fallbackPage = (overrides: Record<string, unknown> = {}) => ({
  kind: "page" as const,
  indexable: true,
  nodeCount: 12,
  stepCount: 11,
  resourceCount: 7,
  roadmap: {
    ...derived,
    root,
    updatedAt: "2026-09-27T00:00:00.000Z",
    ...overrides,
  },
});

describe("roadmap fallback on the existing detail route", () => {
  it("renders the approved roadmap with checklist, Save, facts and attribution", async () => {
    const { RoadmapFallback } = await import(
      "@/components/prepkit/roadmap-detail"
    );
    mocks.page.mockResolvedValue(fallbackPage());
    render(
      await resolve(
        await RoadmapFallback({ locale: "en", slug: derived.slug }),
      ),
    );
    expect(
      screen.getByRole("heading", { level: 1, name: derived.title }),
    ).toBeVisible();
    expect(screen.getByTestId("checklist")).toHaveAttribute(
      "data-roadmap",
      derived.id,
    );
    // Prompt 64 P0-5: the registry role and topic, never the title.
    expect(screen.getByTestId("practice")).toHaveAttribute(
      "data-target",
      `roadmap:${derived.roleId}:${derived.topicId}`,
    );
    expect(screen.getByTestId("report")).toHaveAttribute(
      "data-target",
      `roadmap:${derived.id}`,
    );
    expect(
      screen.getByRole("link", { name: /legal\.ui\.copyright/ }),
    ).toHaveAttribute(
      "href",
      `/en/legal/takedown?targetType=roadmap&targetId=${derived.id}`,
    );
    const facts = screen.getByText(/facts\.steps/).closest("dl");
    expect(facts).toHaveTextContent(/facts\.steps/);
    expect(facts).toHaveTextContent(/facts\.origin/);
    // Prompt 66: the description is the hero's lead (in its source
    // language); source and license keep their own public section.
    const hero = document.querySelector("[data-roadmap-hero]");
    expect(hero).toHaveTextContent(derived.description);
    expect(
      within(hero as HTMLElement)
        .getByText(derived.description)
        .closest('[lang="en"]'),
    ).not.toBeNull();
    expect(document.querySelector("#source-and-license")).toContainElement(
      screen.getByTestId("attribution"),
    );
    expect(screen.getByText(/roadmaps\.detailSubtitle/)).toBeVisible();
    expect(screen.getByTestId("attribution")).toHaveTextContent(
      "data-burst:mit",
    );
    expect(screen.getByTestId("source-language")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /roadmaps\.backToIndex/ }),
    ).toHaveAttribute("href", "/en/roadmaps");
  });

  it("keeps share-alike notices public and omits attribution for original roadmaps", async () => {
    const { RoadmapFallback } = await import(
      "@/components/prepkit/roadmap-detail"
    );
    mocks.page.mockResolvedValue(
      fallbackPage({ license: "cc-by-sa-4.0", sourceRepo: "ciu" }),
    );
    const shareAlike = render(
      await resolve(
        await RoadmapFallback({ locale: "ar", slug: derived.slug }),
      ),
    );
    expect(screen.getByTestId("share-alike")).toHaveTextContent("cc-by-sa-4.0");
    shareAlike.unmount();
    mocks.page.mockResolvedValue(
      fallbackPage({
        origin: "original",
        license: null,
        sourceRepo: null,
        sourceCommit: null,
        lastSynced: null,
        attribution: {},
      }),
    );
    render(
      await resolve(
        await RoadmapFallback({ locale: "en", slug: derived.slug }),
      ),
    );
    expect(screen.queryByTestId("attribution")).toBeNull();
    expect(screen.queryByTestId("source-language")).toBeNull();
  });

  it("redirects a roadmap that a role directory page embeds and 404s an unknown slug", async () => {
    const { RoadmapFallback } = await import(
      "@/components/prepkit/roadmap-detail"
    );
    mocks.page.mockResolvedValue({
      kind: "redirect",
      path: "/roadmaps/backend-engineer",
    });
    await expect(
      RoadmapFallback({ locale: "fr", slug: "backend-path" }),
    ).rejects.toThrow("NEXT_REDIRECT:/fr/roadmaps/backend-engineer");
    mocks.page.mockResolvedValue(null);
    await expect(
      RoadmapFallback({ locale: "en", slug: "missing" }),
    ).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("builds canonical metadata and noindexes a thin roadmap", async () => {
    const { roadmapFallbackMetadata } = await import(
      "@/components/prepkit/roadmap-detail"
    );
    mocks.page.mockResolvedValue(fallbackPage());
    const indexed = await roadmapFallbackMetadata({
      locale: "en",
      slug: derived.slug,
    });
    expect(indexed.alternates?.canonical).toBe(
      "/en/roadmaps/data-engineering-roadmap",
    );
    expect(indexed.robots).toMatchObject({ index: true, follow: true });
    expect(JSON.stringify(indexed.title)).toContain(derived.title);
    expect(indexed.description).toBe(derived.description);
    mocks.page.mockResolvedValue({ ...fallbackPage(), indexable: false });
    const thin = await roadmapFallbackMetadata({
      locale: "en",
      slug: derived.slug,
    });
    expect(thin.robots).toMatchObject({ index: false, follow: true });
    expect(thin.alternates?.canonical).toBe(
      "/en/roadmaps/data-engineering-roadmap",
    );
    mocks.page.mockResolvedValue(null);
    await expect(
      roadmapFallbackMetadata({ locale: "en", slug: "missing" }),
    ).rejects.toThrow("NEXT_NOT_FOUND");
  });
});
