import { render, screen } from "@testing-library/react";
import type React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  rows: [] as Array<{ slug: string }>,
  search: vi.fn(),
  bySlug: vi.fn(),
}));

const chain = {
  from: () => chain,
  where: () => chain,
  orderBy: () => chain,
  limit: async () => mocks.rows,
};

vi.mock("drizzle-orm", () => ({
  and: (...values: unknown[]) => values,
  desc: (value: unknown) => value,
  eq: (...values: unknown[]) => values,
}));
vi.mock("next-intl/server", () => ({
  getTranslations:
    async ({ namespace }: { namespace: string }) =>
    (key: string) =>
      `${namespace}.${key}`,
}));
vi.mock("next/link", () => ({
  default: ({
    href,
    children,
  }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));
vi.mock("@/server/db/client", () => ({ db: { select: () => chain } }));
vi.mock("@/server/db/schema", () => ({
  listings: {
    slug: "slug",
    status: "status",
    updatedAt: "updatedAt",
    id: "id",
  },
}));
vi.mock("@/server/prepkit/listing-search", () => ({
  searchListings: mocks.search,
  listingBySlug: mocks.bySlug,
}));
vi.mock("./instant-search", () => ({
  InstantSearch: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
}));
vi.mock("./search-bar", () => ({
  SearchBar: ({ label }: { label: string }) => (
    <form role="search">{label}</form>
  ),
}));
vi.mock("./listing-card", () => ({
  ListingCard: ({ listing }: { listing: { title: string } }) => (
    <article>{listing.title}</article>
  ),
}));
vi.mock("./state-panel", () => ({
  StatePanel: ({
    title,
    body,
    primaryAction,
  }: {
    title: string;
    body: string;
    primaryAction?: React.ReactNode;
  }) => (
    <section>
      <h2>{title}</h2>
      <p>{body}</p>
      {primaryAction}
    </section>
  ),
}));

import {
  DirectorySearch,
  FeaturedCategories,
  LatestApprovedListings,
} from "./directory-discovery";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.rows = [];
  mocks.search.mockResolvedValue({ facets: [] });
});

describe("directory discovery server components", () => {
  it("renders the localized native search form", async () => {
    render(await DirectorySearch({ locale: "ar" }));
    expect(screen.getByRole("search")).toHaveTextContent(
      "prepkit.directory.browse",
    );
  });

  it("shows only categories with approved facet counts and hides an empty set", async () => {
    const empty = render(await FeaturedCategories({ locale: "en" }));
    expect(empty.container).toBeEmptyDOMElement();
    empty.unmount();
    mocks.search.mockResolvedValue({
      facets: [
        { facet: "category", value: "algorithms", count: 2 },
        { facet: "category", value: "behavioral", count: 0 },
        { facet: "topic", value: "algorithms", count: 9 },
      ],
    });
    render(await FeaturedCategories({ locale: "en" }));
    const links = screen.getAllByRole("link");
    expect(links).toHaveLength(1);
    expect(links[0]).toHaveAttribute("href", "/en/categories/algorithms");
  });

  it("renders the deterministic empty state or approved listing cards", async () => {
    const empty = render(await LatestApprovedListings({ locale: "en" }));
    expect(screen.getByRole("heading")).toHaveTextContent("emptyCatalogTitle");
    // Prompt 58 (D42, from prompt 31): the empty catalog offers a next step.
    expect(screen.getByRole("link", { name: /submit/ })).toHaveAttribute(
      "href",
      "/en/submit",
    );
    empty.unmount();

    mocks.rows = [{ slug: "one" }, { slug: "two" }];
    mocks.bySlug.mockImplementation(async (_db, slug: string) => ({
      id: slug,
      slug,
      title: `Listing ${slug}`,
      attribution: { party: "Fixture" },
      license: "mit",
      sourceRepo: "fixture/repo",
      sourceCommit: "abc",
      lastSynced: null,
    }));
    render(await LatestApprovedListings({ locale: "ar" }));
    expect(screen.getAllByRole("article")).toHaveLength(2);
    expect(mocks.bySlug).toHaveBeenCalledTimes(2);
  });
});
