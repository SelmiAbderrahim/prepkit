import { render, screen, within } from "@testing-library/react";
import { TRPCError } from "@trpc/server";
import type React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  search: vi.fn(),
  roadmapSearch: vi.fn(),
  setLocale: vi.fn(),
}));

vi.mock("next-intl/server", () => ({
  setRequestLocale: mocks.setLocale,
  getTranslations: async ({ namespace }: { namespace: string }) => {
    const t = (key: string, values?: Record<string, unknown>) =>
      `${namespace}.${key}${values ? ` ${JSON.stringify(values)}` : ""}`;
    // Rich text: render the `link` tag with the plain message as children.
    t.rich = (
      key: string,
      values: Record<string, unknown> & {
        link?: (chunks: string) => React.ReactNode;
      },
    ) => {
      const { link, ...plain } = values;
      return link ? link(t(key, plain)) : t(key, plain);
    };
    return t;
  },
}));
vi.mock("@/components/prepkit/detail/member-boundary", () => ({
  MemberActionsBoundary: async ({
    children,
  }: React.PropsWithChildren<{ locale: string }>) => children,
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => "/ar/search",
  useSearchParams: () => new URLSearchParams(),
  permanentRedirect: (url: string) => {
    throw new Error(`permanentRedirect:${url}`);
  },
  redirect: (url: string) => {
    throw new Error(`redirect:${url}`);
  },
}));
vi.mock("@/components/prepkit/active-search-filters", () => ({
  ActiveSearchFilters: () => null,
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
vi.mock("@/lib/trpc/server-caller", () => ({
  createTRPCApi: async () => ({
    listings: { search: mocks.search },
    roadmaps: { search: mocks.roadmapSearch },
  }),
}));
vi.mock("@/components/prepkit/account/remember-search", () => ({
  RememberSearch: ({ href }: { href: string | null }) => (
    <i data-testid="remember">{href ?? "none"}</i>
  ),
}));
vi.mock("@/components/prepkit/facet-filter-rail", async () => ({
  FacetFilterRail: ({ facets }: { facets: unknown[] }) => (
    <nav aria-label="facets">{facets.length}</nav>
  ),
  facetValueLabel: (_t: unknown, facet: string, value: string) =>
    `${facet}:${value}`,
  // The real rule decides whether the rail renders at all (P1-23).
  visibleFacetGroups: (
    await vi.importActual<
      typeof import("@/components/prepkit/facet-filter-rail")
    >("@/components/prepkit/facet-filter-rail")
  ).visibleFacetGroups,
}));
vi.mock("@/components/prepkit/listing-card", () => ({
  // Prompt 70 P1-1: the page builds card models for a client list.
  listingCardModel: (
    _t: unknown,
    _l: unknown,
    listing: { slug: string; title: string },
  ) => ({
    key: listing.slug,
    title: listing.title,
  }),
  listingCardLabels: () => ({}),
  listingCardNotice: () => undefined,
}));
vi.mock("@/components/prepkit/listing-card-list", () => ({
  ListingCardList: ({
    models,
  }: { models: { key: string; title: string }[] }) => (
    <ul>
      {models.map((model) => (
        <li key={model.key}>
          <article>{model.title}</article>
        </li>
      ))}
    </ul>
  ),
}));
vi.mock("@/components/prepkit/roadmap-card", () => ({
  RoadmapCard: ({
    roadmap,
    href,
  }: { roadmap: { title: string }; href: string }) => (
    <article data-kind="roadmap">
      <a href={href}>{roadmap.title}</a>
    </article>
  ),
}));
vi.mock("@/components/prepkit/search-bar", () => ({
  SearchBar: ({ defaultValue }: { defaultValue: string }) => (
    <form role="search">{defaultValue}</form>
  ),
}));
vi.mock("@/components/prepkit/state-panel", () => ({
  StatePanel: ({
    kind,
    title,
    primaryAction,
  }: { kind: string; title: string; primaryAction?: React.ReactNode }) => (
    <section data-kind={kind}>
      <h2>{title}</h2>
      {primaryAction}
    </section>
  ),
}));

import SearchPage, { generateMetadata, searchTitleQuery } from "./page";

const item = {
  slug: "fixture",
  title: "Fixture resource",
  description: "Evidence-backed fixture",
  url: "https://resource.example/item",
  type: "book",
  difficulty: "beginner",
  sponsored: false,
  priceModel: "free",
  disclosure: null,
  tags: ["graphs"],
  license: "mit",
  sourceRepo: "owner/repo",
  sourceCommit: "abcdef",
  lastSynced: "2026-09-26",
  attribution: {
    sourceUrl: "https://source.example",
    party: "Fixture",
    modificationNote: null,
  },
};

/** A complete search result with prompt 61 page fields. */
const res = (over: Record<string, unknown> = {}) => ({
  items: [],
  facets: [],
  facetCounts: [],
  total: 0,
  nextCursor: null,
  revision: "41",
  page: 1,
  pageCount: 1,
  pageSize: 20,
  synonyms: [],
  ...over,
});

const props = (raw: Record<string, string | string[] | undefined>) => ({
  params: Promise.resolve({ locale: "ar" }),
  searchParams: Promise.resolve(raw),
});

beforeEach(() => {
  vi.clearAllMocks();
  mocks.roadmapSearch.mockResolvedValue({ items: [], total: 0 });
});

describe("search route", () => {
  it("builds localized utility metadata", async () => {
    const metadata = await generateMetadata(props({}));
    expect(metadata.robots).toMatchObject({ index: false, follow: true });
    expect(metadata.alternates?.canonical).toContain("/ar/browse");
  });

  it("names the query in the tab title, shortened and still noindex (prompt 70 P2-7)", async () => {
    const metadata = await generateMetadata(props({ q: "python <b>" }));
    expect(JSON.stringify(metadata.title)).toContain(
      'metaTitleQuery {\\"query\\":\\"python <b>\\"}',
    );
    expect(metadata.robots).toMatchObject({ index: false });
    expect(searchTitleQuery("a".repeat(80))).toHaveLength(60);
    expect(searchTitleQuery("  spaced   out  ")).toBe("spaced out");
  });

  it("titles a single-subject filter page by its subject, not 'Search'", async () => {
    mocks.search.mockResolvedValue(res());
    const metadata = await generateMetadata(
      props({ role: "frontend-engineer" }),
    );
    expect(JSON.stringify(metadata.title)).toMatch(/headingSubject/);
    render(await SearchPage(props({ role: "frontend-engineer" })));
    expect(
      screen.getByRole("heading", { level: 1, name: /headingSubject/ }),
    ).toBeVisible();
  });

  it("hides the filter rail and sheet when there is nothing to refine", async () => {
    mocks.search.mockResolvedValue(res());
    render(await SearchPage(props({ q: "graph" })));
    expect(screen.queryByRole("complementary")).toBeNull();
    expect(screen.queryByRole("navigation", { name: "facets" })).toBeNull();
  });

  it("hides facets every result shares, but keeps a selected one removable (P1-23)", async () => {
    const shared = {
      items: [item],
      facetCounts: [
        { facet: "price", value: "free", count: 731 },
        { facet: "difficulty", value: "medium", count: 731 },
        { facet: "language", value: "unknown", count: 4 },
      ],
      total: 731,
      pageCount: 37,
    };
    mocks.search.mockResolvedValue(res(shared));
    const first = render(await SearchPage(props({})));
    expect(screen.queryByRole("complementary")).toBeNull();
    expect(screen.queryByRole("navigation", { name: "facets" })).toBeNull();
    first.unmount();
    render(await SearchPage(props({ price: "free" })));
    expect(
      screen.getAllByRole("navigation", { name: "facets" }).length,
    ).toBeGreaterThan(0);
  });

  it("keeps the generic heading when a query or second filter is present", async () => {
    mocks.search.mockResolvedValue(res());
    render(
      await SearchPage(props({ role: "frontend-engineer", price: "free" })),
    );
    expect(
      screen.getByRole("heading", { level: 1, name: /search\.heading$/ }),
    ).toBeVisible();
  });

  it("normalizes query, filters, arrays and cursors and renders result pagination", async () => {
    mocks.search.mockResolvedValue(
      res({
        items: [item],
        facets: [{ facet: "price", value: "free", count: 1 }],
        total: 1,
        nextCursor: "next_cursor",
        page: null,
      }),
    );
    render(
      await SearchPage(
        props({
          q: ["  graph  ", "ignored"],
          topic: "algorithms",
          type: "invalid",
          cursor: "current_cursor",
        }),
      ),
    );
    expect(mocks.search).toHaveBeenCalledWith({
      query: "graph",
      topic: ["algorithms"],
      cursor: "current_cursor",
    });
    expect(screen.getByRole("article")).toHaveTextContent("Fixture resource");
    // A legacy cursor link keeps its first/next navigation.
    expect(
      screen.getByRole("navigation", { name: /paginationLabel/ }),
    ).toHaveTextContent(/firstPage/);
    expect(
      screen.getByRole("navigation", { name: /paginationLabel/ }),
    ).toHaveTextContent(/nextPage/);
    expect(screen.getByTestId("remember")).toHaveTextContent(
      "/ar/search?q=graph&topic=algorithms",
    );
  });

  it("moves the retired category= name to topic= permanently (prompt 64 P1-8)", async () => {
    await expect(
      SearchPage(
        props({
          q: "graph",
          category: "algorithms",
          topic: "trees",
          sort: "newest",
        }),
      ),
    ).rejects.toThrow(
      "permanentRedirect:/ar/search?q=graph&topic=algorithms&topic=trees&sort=newest",
    );
    expect(mocks.search).not.toHaveBeenCalled();
  });

  it("reads repeated facet values, a sort and a page, never a revision pin (prompt 61 P3.5-P3.7, prompt 70 P1-4)", async () => {
    mocks.search.mockResolvedValue(
      res({
        items: [item],
        facetCounts: [{ facet: "topic", value: "graphs", count: 4 }],
        total: 45,
        page: 2,
        pageCount: 3,
        revision: "41",
      }),
    );
    render(
      await SearchPage(
        props({
          topic: ["trees", "graphs", "nope", "trees"],
          type: ["book", "course"],
          sort: "difficulty_asc",
          page: "2",
          rev: "41",
        }),
      ),
    );
    expect(mocks.search).toHaveBeenCalledWith({
      query: "",
      topic: ["graphs", "trees"],
      type: ["book", "course"],
      sort: "difficulty_asc",
      page: 2,
    });
    // Self-excluding counts feed the rail.
    expect(
      screen.getAllByRole("navigation", { name: "facets" })[0],
    ).toHaveTextContent("1");
    expect(
      screen.getByRole("heading", { level: 2, name: /showingRange/ }),
    ).toHaveTextContent('"start":"21","end":"21","total":45');
    const pages = screen.getByRole("navigation", { name: /paginationLabel/ });
    const current = within(pages).getByRole("link", { current: "page" });
    expect(current).toHaveTextContent("2");
    const next = within(pages).getByRole("link", { name: /nextPageShort/ });
    expect(next.getAttribute("href")).toContain("page=3");
    expect(next.getAttribute("href")).not.toContain("rev=");
    expect(next.getAttribute("href")).toContain("sort=difficulty_asc");
    expect(
      within(pages).getByRole("link", { name: /previousPage/ }),
    ).toHaveAttribute(
      "href",
      "/ar/search?type=book&type=course&topic=graphs&topic=trees&sort=difficulty_asc",
    );
  });

  it("restarts a stale cursor link with its filters and sort", async () => {
    mocks.search.mockRejectedValue(new TRPCError({ code: "CONFLICT" }));
    render(
      await SearchPage(
        props({ topic: "graphs", sort: "free_first", cursor: "abc_DEF-1" }),
      ),
    );
    const panel = screen.getByText(/staleTitle/).closest("section");
    expect(panel).toHaveAttribute("data-kind", "recovery");
    expect(screen.getByRole("link", { name: /restart/ })).toHaveAttribute(
      "href",
      "/ar/search?topic=graphs&sort=free_first",
    );
  });

  it("moves a page past the end to the last page (prompt 70 P1-5)", async () => {
    mocks.search.mockResolvedValue(
      res({ items: [], total: 30, page: 9, pageCount: 2, revision: "5" }),
    );
    await expect(
      SearchPage(props({ page: "9", topic: "graphs", rev: "5" })),
    ).rejects.toThrow("redirect:/ar/search?topic=graphs&page=2");
  });

  it("serves the current page for a number after the catalog changed (prompt 70 P1-4)", async () => {
    mocks.search.mockResolvedValue(
      res({ items: [item], total: 45, page: 2, pageCount: 3, revision: "99" }),
    );
    render(await SearchPage(props({ page: "2", rev: "41" })));
    expect(screen.queryByText(/staleTitle/)).toBeNull();
    expect(mocks.search).toHaveBeenCalledWith({ query: "", page: 2 });
  });

  it("suggests a curated spelling for a zero-result query and keeps the entered one", async () => {
    mocks.search.mockResolvedValue(res());
    render(
      await SearchPage(props({ q: "dynamc programing", topic: "graphs" })),
    );
    expect(
      screen.getByRole("heading", { level: 1, name: /dynamc programing/ }),
    ).toBeVisible();
    const hint = screen.getByRole("link", { name: /didYouMean/ });
    expect(hint).toHaveTextContent(/dynamic programming/);
    expect(hint).toHaveAttribute(
      "href",
      "/ar/search?q=dynamic+programming&topic=graphs",
    );
  });

  it("accepts a bounded slug-shaped company facet", async () => {
    mocks.search.mockResolvedValue(res());
    await SearchPage(props({ company: "fixture-company" }));
    expect(mocks.search).toHaveBeenCalledWith({
      query: "",
      company: ["fixture-company"],
      page: 1,
    });
  });

  it("hides numbered pages for a single page and shows both ends otherwise", async () => {
    mocks.search.mockResolvedValueOnce(res({ items: [item], total: 1 }));
    const { unmount } = render(await SearchPage(props({})));
    expect(
      screen.queryByRole("navigation", { name: /paginationLabel/ }),
    ).toBeNull();
    unmount();
    mocks.search.mockResolvedValueOnce(
      res({ items: [item], total: 41, page: 1, pageCount: 3 }),
    );
    render(await SearchPage(props({})));
    const pages = screen.getByRole("navigation", { name: /paginationLabel/ });
    expect(
      within(pages).queryByRole("link", { name: /previousPage/ }),
    ).toBeNull();
    expect(
      within(pages).getByRole("link", { name: /nextPageShort/ }),
    ).toHaveAttribute("href", "/ar/search?page=2");
  });

  it.each([
    // Prompt 58 (D42, from prompt 31): an empty catalog still offers a step.
    [{}, "emptyCatalogTitle", "submit"],
    // A query alone gets query-specific copy and popular searches, never
    // "remove a filter" advice when there is no filter.
    [{ q: "graph" }, "emptyQueryTitle", "browseAll"],
    [{ price: "free" }, "emptyTitle", "filters.clear"],
  ] as const)(
    "renders an honest empty state %#",
    async (raw, title, action) => {
      mocks.search.mockResolvedValue(res());
      render(await SearchPage(props({ ...raw })));
      expect(
        screen.getByRole("heading", { name: new RegExp(title) }),
      ).toBeVisible();
      const link = screen.getByRole("link", { name: new RegExp(action) });
      expect(link).toBeVisible();
      if (action === "submit")
        expect(link).toHaveAttribute("href", "/ar/submit");
    },
  );

  it.each(["CONFLICT", "BAD_REQUEST"] as const)(
    "recovers from a stale %s cursor",
    async (code) => {
      mocks.search.mockRejectedValue(new TRPCError({ code }));
      render(await SearchPage(props({ q: "graph", cursor: "stale" })));
      expect(screen.getByText(/staleTitle/).closest("section")).toHaveAttribute(
        "data-kind",
        "recovery",
      );
    },
  );

  it("renders retry states for request failure with valid and invalid cursors", async () => {
    mocks.search.mockRejectedValue(new Error("synthetic"));
    const { unmount } = render(
      await SearchPage(props({ cursor: "cursor_ok", q: "graph" })),
    );
    expect(screen.getByRole("link", { name: /retry/ })).toHaveAttribute(
      "href",
      "/ar/search?q=graph&cursor=cursor_ok",
    );
    unmount();
    const invalidCursorRender = render(
      await SearchPage(props({ cursor: "bad cursor", q: "graph" })),
    );
    expect(screen.getByRole("link", { name: /retry/ })).toHaveAttribute(
      "href",
      "/ar/search?q=graph",
    );
    invalidCursorRender.unmount();
    render(await SearchPage(props({ cursor: "cursor_only" })));
    expect(screen.getByRole("link", { name: /retry/ })).toHaveAttribute(
      "href",
      "/ar/search?cursor=cursor_only",
    );
  });
});

const roadmapHit = {
  id: "11111111-1111-4111-8111-111111111111",
  slug: "data-engineering-roadmap",
  title: "Data Engineering roadmap",
  description: "Derived roadmap fixture.",
  roleId: "data-engineer",
  topicId: null,
  origin: "derived",
  license: "mit",
  sourceRepo: "data-engineering-roadmap",
  sourceCommit: "7dc77bcf09905298402b58f6dee83e7926058a47",
  lastSynced: "2026-09-26T00:00:00.000Z",
  attribution: { party: "data-burst" },
  nodeCount: 42,
  stepCount: 41,
};

describe("roadmap entity kind (prompt 61 P1.6)", () => {
  it("lists approved roadmaps for a kind-only query without a listing search", async () => {
    mocks.roadmapSearch.mockResolvedValue({ items: [roadmapHit], total: 1 });
    render(await SearchPage(props({ kind: "roadmap" })));
    expect(mocks.search).not.toHaveBeenCalled();
    expect(mocks.roadmapSearch).toHaveBeenCalledWith({ query: "" });
    // The card receives the locale-less path and prefixes the locale itself.
    expect(
      screen.getByRole("link", { name: roadmapHit.title }),
    ).toHaveAttribute("href", "/roadmaps/data-engineering-roadmap");
    expect(screen.getByText(/roadmapCount/)).toBeVisible();
    const kinds = screen.getByRole("navigation", { name: /kind\.label/ });
    expect(
      within(kinds).getByRole("link", { name: /kind\.roadmap/ }),
    ).toHaveAttribute("aria-current", "page");
    expect(
      within(kinds).getByRole("link", { name: /kind\.listing/ }),
    ).toHaveAttribute("href", "/ar/search");
  });

  it("maps role and topic, and explains listing-only filters instead of ignoring them", async () => {
    mocks.roadmapSearch.mockResolvedValue({ items: [], total: 0 });
    render(
      await SearchPage(
        props({
          kind: "roadmap",
          q: "data",
          role: "data-engineer",
          topic: "databases",
          type: "book",
          difficulty: "easy",
          cursor: "abc",
        }),
      ),
    );
    expect(mocks.roadmapSearch).toHaveBeenCalledWith({
      query: "data",
      roleId: "data-engineer",
      topicId: "databases",
    });
    const notice = screen.getByRole("note");
    expect(notice).toHaveTextContent(/kind\.unsupportedFilters/);
    expect(notice).toHaveTextContent(/type/);
    expect(notice).toHaveTextContent(/difficulty/);
    expect(
      within(notice).getByRole("link", { name: /kind\.removeUnsupported/ }),
    ).toHaveAttribute(
      "href",
      "/ar/search?q=data&topic=databases&role=data-engineer&kind=roadmap",
    );
    expect(screen.getByText(/roadmapEmptyTitle/)).toBeVisible();
    expect(screen.queryByRole("navigation", { name: "facets" })).toBeNull();
  });

  it("names a sort, a page or a second role it cannot apply to roadmaps", async () => {
    mocks.roadmapSearch.mockResolvedValue({ items: [roadmapHit], total: 1 });
    render(
      await SearchPage(
        props({
          kind: "roadmap",
          role: ["data-engineer", "backend-engineer"],
          sort: "free_first",
          page: "2",
        }),
      ),
    );
    expect(mocks.roadmapSearch).toHaveBeenCalledWith({ query: "" });
    const notes = screen.getAllByRole("note");
    expect(notes.map((note) => note.textContent).join(" ")).toMatch(
      /unsupportedFilters.*role/,
    );
    expect(
      document.querySelector("[data-pk-roadmap-order-note]"),
    ).toHaveTextContent(/unsupportedOrder/);
  });

  it("surfaces matching roadmaps from a listing search for 'roadmap'", async () => {
    // Audit A26: searching "roadmap" found no roadmap.
    mocks.search.mockResolvedValue(res({ items: [item], total: 1 }));
    mocks.roadmapSearch.mockResolvedValue({ items: [roadmapHit], total: 3 });
    render(await SearchPage(props({ q: "roadmap" })));
    expect(mocks.search).toHaveBeenCalledWith({ query: "roadmap", page: 1 });
    expect(mocks.roadmapSearch).toHaveBeenCalledWith({
      query: "roadmap",
      limit: 3,
    });
    const block = screen.getByRole("region", { name: /roadmapMatches/ });
    expect(
      within(block).getByRole("link", { name: roadmapHit.title }),
    ).toBeVisible();
    expect(
      within(block).getByRole("link", { name: /roadmapMatchesAll/ }),
    ).toHaveAttribute("href", "/ar/search?q=roadmap&kind=roadmap");
    expect(screen.getByText("Fixture resource")).toBeVisible();
  });

  it("keeps legacy listing output when the roadmap read fails or finds nothing", async () => {
    mocks.search.mockResolvedValue(res({ items: [item], total: 1 }));
    mocks.roadmapSearch.mockRejectedValue(new Error("offline"));
    render(await SearchPage(props({ q: "graphs", kind: "unknown" })));
    expect(mocks.search).toHaveBeenCalledWith({ query: "graphs", page: 1 });
    expect(screen.queryByRole("region", { name: /roadmapMatches/ })).toBeNull();
    expect(screen.getByText("Fixture resource")).toBeVisible();
  });

  it("renders a retry state when the roadmap search fails", async () => {
    mocks.roadmapSearch.mockRejectedValue(new Error("offline"));
    render(await SearchPage(props({ kind: "roadmap" })));
    expect(screen.getByText(/errorTitle/)).toBeVisible();
  });
});
