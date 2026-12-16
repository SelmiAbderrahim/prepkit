import { render, screen } from "@testing-library/react";
import type React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ index: vi.fn() }));

vi.mock("next-intl/server", () => ({
  setRequestLocale: vi.fn(),
  getTranslations:
    async ({ namespace }: { namespace: string }) =>
    (key: string, values?: Record<string, string | number>) =>
      `${namespace}.${key}${values?.family ? `:${values.family}` : ""}${
        values?.count !== undefined ? `:${values.count}` : ""
      }${values?.listings !== undefined ? `:min${values.listings}` : ""}`,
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
vi.mock("./detail/member-boundary", () => ({
  MemberActionsBoundary: ({ children }: { children: React.ReactNode }) => (
    <div data-member-boundary>{children}</div>
  ),
}));
vi.mock("./detail/lazy-favorite-toggle", () => ({
  LazyFavoriteToggle: ({
    targetType,
    targetId,
    title,
  }: { targetType: string; targetId: string; title: string }) => (
    <button type="button" data-target={`${targetType}:${targetId}`}>
      save:{title}
    </button>
  ),
}));
vi.mock("./detail/guest-sync-offer", () => ({
  GuestSyncOffer: () => <section data-guest-sync />,
}));
vi.mock("@/server/prepkit/directory-pages", () => ({
  directoryIndex: mocks.index,
}));

import BestHub, {
  generateMetadata as bestMetadata,
} from "@/app/[locale]/(prepkit)/(directory)/best/page";
import CompaniesHub, {
  generateMetadata as companiesMetadata,
} from "@/app/[locale]/(prepkit)/(directory)/companies/page";
import LanguagesHub, {
  generateMetadata as languagesMetadata,
} from "@/app/[locale]/(prepkit)/(directory)/languages/page";
import TopicsHub, {
  generateMetadata as topicsMetadata,
} from "@/app/[locale]/(prepkit)/(directory)/topics/page";
import { DirectoryBacklinks } from "./directory-backlinks";
import { DirectoryHub } from "./directory-hub";

const page = (family: string, slug: string, en: string, ar: string) => ({
  family,
  slug,
  editorial: {
    copies: {
      en: { title: en, description: `Description ${en}` },
      ar: { title: ar, description: `وصف ${ar}` },
    },
  },
  listings: [{ slug: "selected-listing" }],
  questions: [{ slug: "selected-question" }],
  originalQuestions: [] as { slug: string }[],
});

beforeEach(() => {
  vi.clearAllMocks();
  mocks.index.mockResolvedValue([
    page("best", "zulu", "Zulu guide", "دليل زولو"),
    page("best", "alpha", "Alpha guide", "دليل ألفا"),
    page("topic", "graphs", "Graph guide", "دليل الرسوم"),
  ]);
});

describe("programmatic family hubs", () => {
  it.each([
    ["best", BestHub, bestMetadata, "/en/best"],
    ["company", CompaniesHub, companiesMetadata, "/en/companies"],
    ["language", LanguagesHub, languagesMetadata, "/en/languages"],
    ["topic", TopicsHub, topicsMetadata, "/en/topics"],
  ] as const)(
    "gives the %s route localized canonical metadata",
    async (_family, Component, metadata, canonical) => {
      const props = { params: Promise.resolve({ locale: "en" }) };
      expect(Component).toBeTypeOf("function");
      const result = await metadata(props);
      expect(result.alternates?.canonical).toBe(canonical);
      expect(result.openGraph?.url).toBe(`http://localhost:3000${canonical}`);
      expect(result.title).toEqual({
        absolute: expect.stringContaining("PrepKit"),
      });
      expect(result.description).toEqual(expect.any(String));
    },
  );

  it("renders only approved family members in locale order with breadcrumb and item-list JSON-LD", async () => {
    const html = renderToStaticMarkup(
      await DirectoryHub({
        family: "best",
        params: Promise.resolve({ locale: "en" }),
      }),
    );
    expect(html).toContain('"@type":"BreadcrumbList"');
    expect(html).toContain('"@type":"ItemList"');
    expect(html.indexOf("Alpha guide")).toBeLessThan(
      html.indexOf("Zulu guide"),
    );
    expect(html).not.toContain("Graph guide");
    expect(html).toContain('href="/en/best/alpha"');
    expect(html).toContain('href="/en/topics"');
  });

  it.each([
    ["en", "ltr"],
    ["ar", "rtl"],
  ] as const)(
    "renders the %s hub fixture in %s direction",
    async (locale, dir) => {
      render(
        <section lang={locale} dir={dir} data-testid="locale-shell">
          {
            await DirectoryHub({
              family: "best",
              params: Promise.resolve({ locale }),
            })
          }
        </section>,
      );
      expect(screen.getByTestId("locale-shell")).toHaveAttribute("dir", dir);
      expect(screen.getAllByRole("link").length).toBeGreaterThanOrEqual(6);
    },
  );

  it("adds Save to company cards only (prompt 61 P4.3)", async () => {
    mocks.index.mockResolvedValue([
      { ...page("company", "acme", "Acme", "أكمي"), company: { id: "c1" } },
    ]);
    const company = renderToStaticMarkup(
      await DirectoryHub({
        family: "company",
        params: Promise.resolve({ locale: "en" }),
      }),
    );
    expect(company).toContain('data-target="company:c1"');
    expect(company).toContain("data-member-boundary");
    // A company saved here as a guest can be merged here after sign-in.
    expect(company).toContain("data-guest-sync");
    const best = renderToStaticMarkup(
      await DirectoryHub({
        family: "best",
        params: Promise.resolve({ locale: "en" }),
      }),
    );
    expect(best).not.toContain("data-target");
    expect(best).not.toContain("data-member-boundary");
    expect(best).not.toContain("data-guest-sync");
  });

  it("renders an empty utility state, emits no ItemList, and marks metadata noindex", async () => {
    mocks.index.mockResolvedValue([]);
    const html = renderToStaticMarkup(
      await DirectoryHub({
        family: "company",
        params: Promise.resolve({ locale: "en" }),
      }),
    );
    expect(html).not.toContain('"@type":"ItemList"');
    expect(html).toContain("prepkit.directory.hubs.emptyTitle");
    const metadata = await companiesMetadata({
      params: Promise.resolve({ locale: "en" }),
    });
    expect(metadata.robots).toMatchObject({ index: false, follow: true });
  });
});

describe("hub depth (content-depth program, 2026-12-10)", () => {
  const ldBlocks = (html: string) =>
    [
      ...html.matchAll(
        /<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g,
      ),
    ].map((match) => JSON.parse(match[1] ?? "{}"));

  it("shows the counts the reader already computed and hides zero counts", async () => {
    mocks.index.mockResolvedValue([
      {
        ...page("topic", "graphs", "Graph guide", "دليل الرسوم"),
        listings: [{ slug: "a" }, { slug: "b" }, { slug: "c" }],
        questions: [],
        originalQuestions: Array.from({ length: 8 }, (_, i) => ({
          slug: `o${i}`,
        })),
      },
    ]);
    const html = renderToStaticMarkup(
      await DirectoryHub({
        family: "topic",
        params: Promise.resolve({ locale: "en" }),
      }),
    );
    expect(html).toContain("prepkit.directory.hubs.counts.resources:3");
    expect(html).toContain("prepkit.directory.hubs.counts.practice:8");
    expect(html).not.toContain("prepkit.directory.hubs.counts.questions");
  });

  it("renders the how-built note and a three-question FAQ with FAQPage JSON-LD", async () => {
    const html = renderToStaticMarkup(
      await DirectoryHub({
        family: "best",
        params: Promise.resolve({ locale: "en" }),
      }),
    );
    expect(html).toContain("prepkit.directory.hubs.best.intro");
    expect(html).toContain("prepkit.directory.hubs.howBuilt.title");
    for (const id of ["reviewed", "original", "attribution", "noPaid"])
      expect(html).toContain(`prepkit.directory.hubs.howBuilt.${id}`);
    const blocks = ldBlocks(html);
    expect(blocks.map((block) => block["@type"])).toEqual([
      "BreadcrumbList",
      "ItemList",
      "FAQPage",
    ]);
    const faq = blocks.find((block) => block["@type"] === "FAQPage");
    expect(faq.mainEntity).toHaveLength(3);
    expect(faq.mainEntity[1]).toMatchObject({
      name: "prepkit.directory.hubs.best.faq.publishing.question",
      // The threshold comes from DIRECTORY_GUARD, not from catalog prose.
      acceptedAnswer: {
        text: "prepkit.directory.hubs.best.faq.publishing.answer:min8",
      },
    });
  });

  it("keeps the how-built note but omits the FAQ and FAQPage on an empty hub", async () => {
    mocks.index.mockResolvedValue([]);
    const html = renderToStaticMarkup(
      await DirectoryHub({
        family: "language",
        params: Promise.resolve({ locale: "ar" }),
      }),
    );
    expect(html).toContain("prepkit.directory.hubs.howBuilt.title");
    expect(html).not.toContain("prepkit.directory.hubs.faqTitle");
    expect(ldBlocks(html).map((block) => block["@type"])).toEqual([
      "BreadcrumbList",
    ]);
  });

  it("gives every family three FAQ entries and guard-derived values", async () => {
    const { HUB_FAQ_IDS, hubGuardValues } = await import("./hub-guide");
    for (const ids of Object.values(HUB_FAQ_IDS)) expect(ids).toHaveLength(3);
    expect(hubGuardValues("topic")).toMatchObject({
      listings: 3,
      questions: 8,
    });
    expect(hubGuardValues("role")).toMatchObject({ listings: 5, nodes: 8 });
  });
});

describe("reviewed directory backlinks", () => {
  it.each([
    ["listing", "selected-listing", ["Alpha guide", "Zulu guide"]],
    ["question", "selected-question", ["Alpha guide", "Zulu guide"]],
  ] as const)(
    "links a selected %s to the reviewed pages that include it",
    async (kind, slug, names) => {
      render(await DirectoryBacklinks({ locale: "en", kind, slug }));
      for (const name of names)
        expect(screen.getByRole("link", { name })).toBeVisible();
      expect(screen.getAllByRole("link")).toHaveLength(3);
    },
  );

  it("renders nothing when no reviewed page selects the record", async () => {
    const result = await DirectoryBacklinks({
      locale: "ar",
      kind: "listing",
      slug: "not-selected",
    });
    expect(result).toBeNull();
  });
});
