import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  entries: [] as {
    path: string;
    family: string;
    titles?: Record<string, string>;
  }[],
  hubs: [
    { path: "/best", family: "pages" },
    { path: "/roadmaps", family: "pages" },
    { path: "/topics", family: "pages" },
    { path: "/companies", family: "pages" },
    { path: "/languages", family: "pages" },
    {
      path: "/best/algorithms",
      family: "programmatic",
      titles: { en: "Algorithm resources", ar: "مصادر الخوارزميات" },
    },
  ],
}));
mocks.entries = mocks.hubs;

vi.mock("@/server/prepkit/seo-discovery", () => ({
  seoEntries: async () => mocks.entries,
}));
vi.mock("next-intl/server", () => ({
  setRequestLocale: vi.fn(),
  getTranslations:
    async ({ namespace }: { namespace: string }) =>
    (key: string) =>
      `${namespace}.${key}`,
}));

import SitemapPage, {
  generateMetadata,
} from "@/app/[locale]/(prepkit)/(directory)/sitemap/page";
import {
  SITEMAP_STATIC_PATHS,
  sitemapLabels,
} from "@/lib/prepkit/sitemap-labels";

describe("programmatic HTML sitemap", () => {
  it("has a label for every static discovery path (P2-24)", () => {
    const labels = sitemapLabels(
      new Proxy({} as Parameters<typeof sitemapLabels>[0], {
        get: (_target, key) => `label:${String(key)}`,
      }),
    );
    for (const path of SITEMAP_STATIC_PATHS)
      expect(labels[path]).toMatch(/^label:/);
  });

  it.each(["en", "ar"] as const)(
    "names every static page with a localized label and links home once (P2-24) in %s",
    async (locale) => {
      mocks.entries = [
        ...[
          "",
          "/roadmaps",
          "/questions",
          "/companies/ai-policies",
          "/browse",
          "/faq",
          "/submit",
          "/newsletter",
          "/legal",
        ].map((path) => ({ path, family: "pages" })),
        { path: "/legal/terms", family: "legal" },
      ];
      try {
        const html = renderToStaticMarkup(
          await SitemapPage({ params: Promise.resolve({ locale }) }),
        );
        const texts = [...html.matchAll(/<a [^>]*>([^<]*)</g)].map(
          (match) => match[1],
        );
        expect(texts.filter((text) => text?.startsWith("/"))).toEqual([]);
        expect(texts.filter((text) => text === "PrepKit")).toHaveLength(1);
        for (const label of [
          "prepkit.seo.homeLink",
          "prepkit.shell.nav.questions",
          "prepkit.shell.nav.companyPolicies",
          "prepkit.shell.footer.faq",
          "prepkit.legal.pages.terms.title",
        ])
          expect(texts).toContain(label);
        expect(html).toContain('aria-current="page"');
      } finally {
        mocks.entries = mocks.hubs;
      }
    },
  );

  it.each([
    ["en", "Algorithm resources"],
    ["ar", "مصادر الخوارزميات"],
  ] as const)(
    "lists every family hub and approved page with localized labels in %s",
    async (locale, pageTitle) => {
      const html = renderToStaticMarkup(
        await SitemapPage({ params: Promise.resolve({ locale }) }),
      );
      for (const [path, key] of [
        ["best", "best"],
        ["roadmaps", "role"],
        ["topics", "topic"],
        ["companies", "company"],
        ["languages", "language"],
      ]) {
        expect(html).toContain(`href="/${locale}/${path}"`);
        expect(html).toContain(`prepkit.directory.hubs.${key}.title`);
      }
      expect(html).toContain(`href="/${locale}/best/algorithms"`);
      expect(html).toContain(pageTitle);
      expect(html).toContain('"@type":"ItemList"');
      expect(html).toContain('"@type":"BreadcrumbList"');
    },
  );

  it("publishes localized self-canonical metadata with reciprocal alternates", async () => {
    const metadata = await generateMetadata({
      params: Promise.resolve({ locale: "ar" }),
    });
    expect(metadata.alternates?.canonical).toBe("/ar/sitemap");
    expect(Object.keys(metadata.alternates?.languages ?? {})).toHaveLength(9);
    expect(metadata.alternates?.languages?.["x-default"]).toBe("/en/sitemap");
    expect(metadata.robots).toMatchObject({ index: true, follow: true });
  });
});
