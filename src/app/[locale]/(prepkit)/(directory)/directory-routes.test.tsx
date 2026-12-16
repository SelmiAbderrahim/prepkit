import { render, screen } from "@testing-library/react";
import type React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  index: vi.fn(),
  read: vi.fn(),
  fallback: vi.fn(),
  roadmapIndex: vi.fn(),
  directoryPage: vi.fn(({ family }: { family: string }) => (
    <main>{family}</main>
  )),
  metadata: vi.fn((family: string) => ({ title: family })),
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
  renderOg: vi.fn((locale: string, content: object) => ({ locale, content })),
  searchPage: vi.fn(({ searchParams }: { searchParams: Promise<unknown> }) => (
    <output data-params={JSON.stringify(searchParams)}>search</output>
  )),
}));

vi.mock("next-intl/server", () => ({
  setRequestLocale: vi.fn(),
  getTranslations:
    async ({ namespace }: { namespace: string }) =>
    (key: string) =>
      `${namespace}.${key}`,
}));
vi.mock("next/navigation", () => ({ notFound: mocks.notFound }));
vi.mock("next/link", () => ({
  default: ({
    href,
    children,
  }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));
vi.mock("@/lib/seo/og", () => ({ renderOgImage: mocks.renderOg }));
vi.mock("@/server/prepkit/directory-pages", () => ({
  directoryIndex: mocks.index,
  readDirectoryPage: mocks.read,
  readRoadmapFallback: mocks.fallback,
}));
vi.mock("@/server/prepkit/roadmap-pages", () => ({
  readRoadmapIndex: mocks.roadmapIndex,
}));
vi.mock("@/components/prepkit/roadmap-detail", () => ({
  RoadmapFallback: async () => <main>roadmap fallback</main>,
  roadmapFallbackMetadata: async () => ({ title: "roadmap fallback" }),
}));
vi.mock("@/components/prepkit/directory-page", () => ({
  DirectoryPage: mocks.directoryPage,
  directoryMetadata: mocks.metadata,
}));
vi.mock("./search/page", () => ({ default: mocks.searchPage }));
vi.mock("../(public)/layout", () => ({
  default: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

import { GET as bestOg } from "./best/[slug]/og/route";
import BestPage, {
  generateMetadata as bestMetadata,
  revalidate as bestRevalidate,
} from "./best/[slug]/page";
import { GET as browseOg } from "./browse/og/route";
import CategoryPage, {
  generateMetadata as categoryMetadata,
  generateStaticParams as categoryParams,
} from "./categories/[slug]/page";
import { GET as companyOg } from "./companies/[slug]/og/route";
import CompanyPage, {
  generateMetadata as companyMetadata,
} from "./companies/[slug]/page";
import { GET as languageOg } from "./languages/[slug]/og/route";
import LanguagePage, {
  generateMetadata as languageMetadata,
} from "./languages/[slug]/page";
import DirectoryLayout from "./layout";
import { GET as roleOg } from "./roadmaps/[slug]/og/route";
import RolePage, {
  generateMetadata as roleMetadata,
} from "./roadmaps/[slug]/page";
import { GET as topicOg } from "./topics/[slug]/og/route";
import TopicPage, {
  generateMetadata as topicMetadata,
} from "./topics/[slug]/page";
import TypePage, {
  generateMetadata as typeMetadata,
  generateStaticParams as typeParams,
} from "./types/[slug]/page";

const params = Promise.resolve({ locale: "en", slug: "fixture" });
const index = ["best", "role", "topic", "company", "language"].map(
  (family) => ({ family, slug: `${family}-fixture` }),
);
const directory = {
  editorial: {
    copies: { en: { title: "Synthetic OG title", description: "Description" } },
  },
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.index.mockResolvedValue(index);
  mocks.read.mockResolvedValue(directory);
  mocks.fallback.mockResolvedValue(null);
  mocks.roadmapIndex.mockResolvedValue({ items: [] });
});

describe("programmatic route wrappers", () => {
  it("renders DB-backed families per request instead of from build-time params", async () => {
    for (const mod of await Promise.all([
      import("./best/[slug]/page"),
      import("./roadmaps/[slug]/page"),
      import("./topics/[slug]/page"),
      import("./companies/[slug]/page"),
      import("./languages/[slug]/page"),
    ]))
      expect(mod).not.toHaveProperty("generateStaticParams");
    expect(bestRevalidate).toBe(60);
  });

  it.each([
    [BestPage, "best"],
    [RolePage, "role"],
    [TopicPage, "topic"],
    [CompanyPage, "company"],
    [LanguagePage, "language"],
  ] as const)("maps a route component to the %s family", (Page, family) => {
    render(<Page params={params} />);
    expect(screen.getByText(family)).toBeVisible();
    expect(mocks.directoryPage).toHaveBeenLastCalledWith(
      expect.objectContaining({ family }),
      undefined,
    );
  });

  it("lets only the role route fall back to an approved roadmap aggregate", async () => {
    // Prompt 61: an approved roadmap without a qualified role page had no URL.
    render(<RolePage params={params} />);
    expect(mocks.directoryPage).toHaveBeenLastCalledWith(
      expect.objectContaining({
        family: "role",
        fallback: expect.any(Function),
      }),
      undefined,
    );
    await roleMetadata({ params });
    expect(mocks.metadata).toHaveBeenLastCalledWith(
      "role",
      { params },
      expect.any(Function),
    );
    render(<TopicPage params={params} />);
    expect(mocks.directoryPage).toHaveBeenLastCalledWith(
      expect.not.objectContaining({ fallback: expect.anything() }),
      undefined,
    );
  });

  it("delegates family metadata and wraps the public layout", async () => {
    expect(await bestMetadata({ params })).toEqual({ title: "best" });
    expect(await roleMetadata({ params })).toEqual({ title: "role" });
    expect(await topicMetadata({ params })).toEqual({ title: "topic" });
    expect(await companyMetadata({ params })).toEqual({ title: "company" });
    expect(await languageMetadata({ params })).toEqual({ title: "language" });
    expect(mocks.metadata).toHaveBeenCalledTimes(5);
    render(
      await DirectoryLayout({
        params: Promise.resolve({ locale: "en" }),
        children: <p>Directory child</p>,
      }),
    );
    expect(screen.getByText("Directory child")).toBeVisible();
  });

  it("builds category and type static params, localized metadata and URL-backed facets", async () => {
    expect(categoryParams().length).toBeGreaterThan(1);
    expect(typeParams().length).toBeGreaterThan(1);
    const category = categoryParams()[0]!;
    const type = typeParams()[0]!;
    await expect(
      categoryMetadata({
        params: Promise.resolve({ locale: "ar", slug: category.slug }),
        searchParams: Promise.resolve({}),
      }),
    ).resolves.toMatchObject({ robots: { index: false, follow: true } });
    await expect(
      typeMetadata({
        params: Promise.resolve({ locale: "en", slug: type.slug }),
        searchParams: Promise.resolve({}),
      }),
    ).resolves.toMatchObject({ robots: { index: false, follow: true } });

    await CategoryPage({
      params: Promise.resolve({ locale: "en", slug: category.slug }),
      searchParams: Promise.resolve({ q: "graph" }),
    });
    await TypePage({
      params: Promise.resolve({ locale: "en", slug: type.slug }),
      searchParams: Promise.resolve({ q: "graph" }),
    });
    expect(mocks.searchPage).toHaveBeenCalledTimes(2);
    const categorySearch =
      await mocks.searchPage.mock.calls[0]![0].searchParams;
    const typeSearch = await mocks.searchPage.mock.calls[1]![0].searchParams;
    expect(categorySearch).toMatchObject({
      q: "graph",
      category: expect.any(String),
    });
    expect(typeSearch).toMatchObject({ q: "graph", type: expect.any(String) });
  });

  it("404s unknown category and type slugs in metadata and page paths", async () => {
    const invalid = {
      params: Promise.resolve({ locale: "en", slug: "not-a-registry-value" }),
      searchParams: Promise.resolve({}),
    };
    await expect(categoryMetadata(invalid)).rejects.toThrow("NEXT_NOT_FOUND");
    await expect(typeMetadata(invalid)).rejects.toThrow("NEXT_NOT_FOUND");
    await expect(CategoryPage(invalid)).rejects.toThrow("NEXT_NOT_FOUND");
    await expect(TypePage(invalid)).rejects.toThrow("NEXT_NOT_FOUND");
  });
});

describe("localized OG handlers", () => {
  it.each([
    [bestOg, "best"],
    [roleOg, "role"],
    [topicOg, "topic"],
    [companyOg, "company"],
    [languageOg, "language"],
  ] as const)("renders the %s family OG image", async (handler, family) => {
    const response = await handler(new Request("https://example.test"), {
      params,
    });
    expect(mocks.read).toHaveBeenLastCalledWith(family, "fixture");
    expect(response).toEqual({
      locale: "en",
      content: { eyebrow: "PrepKit", title: "Synthetic OG title" },
    });
    expect(mocks.renderOg).toHaveBeenLastCalledWith("en", {
      eyebrow: "PrepKit",
      title: "Synthetic OG title",
    });
  });

  it("renders localized browse OG and rejects missing family copy", async () => {
    const response = await browseOg(new Request("https://example.test"), {
      params: Promise.resolve({ locale: "ar" }),
    });
    expect(response).toEqual({
      locale: "ar",
      content: { eyebrow: "PrepKit", title: "prepkit.search.metaTitle" },
    });
    mocks.read.mockResolvedValue(null);
    for (const handler of [bestOg, roleOg, topicOg, companyOg, languageOg]) {
      await expect(
        handler(new Request("https://example.test"), { params }),
      ).rejects.toThrow("NEXT_NOT_FOUND");
    }
  });

  it("titles the role OG card from the roadmap served on its own URL", async () => {
    mocks.read.mockResolvedValue(null);
    mocks.fallback.mockResolvedValue({ title: "Grind 75 by topic" });
    await expect(
      roleOg(new Request("https://example.test"), { params }),
    ).resolves.toEqual({
      locale: "en",
      content: { eyebrow: "PrepKit", title: "Grind 75 by topic" },
    });
    expect(mocks.fallback).toHaveBeenLastCalledWith("fixture");
  });
});
