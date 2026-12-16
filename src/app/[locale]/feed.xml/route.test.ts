// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  rows: [] as Array<{
    slug: string;
    title: string;
    publishedAt: string | null;
  }>,
  pages: [] as Array<{
    family: "best" | "role" | "topic" | "company" | "language";
    slug: string;
    editorial: {
      reviewedAt: string;
      copies: Record<string, { title: string }>;
    };
  }>,
}));

vi.mock("@/server/prepkit/seo-discovery", () => ({
  seoListings: async () => mocks.rows,
}));
// 3x prompt 14: approved directory pages join the feed.
vi.mock("@/server/prepkit/directory-pages", () => ({
  directoryIndex: async () => mocks.pages,
}));
vi.mock("next-intl/server", () => ({
  getTranslations:
    async ({ locale }: { locale: string }) =>
    (key: string) =>
      `${locale}:${key}`,
}));

import { GET } from "./route";

describe("localized approved-listing RSS feed", () => {
  beforeEach(() => {
    mocks.rows = [];
    mocks.pages = [];
  });

  it("rejects unknown locales without publishing a body", async () => {
    const response = await GET(new Request("http://localhost/feed.xml"), {
      params: Promise.resolve({ locale: "xx" }),
    });
    expect(response.status).toBe(404);
    expect(response.headers.get("x-robots-tag")).toBe("noindex");
  });

  it("orders by first approval, excludes unpublished rows, caps at 50 and escapes XML", async () => {
    mocks.rows = [
      { slug: "unpublished", title: "Hidden", publishedAt: null },
      ...Array.from({ length: 52 }, (_, index) => ({
        slug: `listing-${index}`,
        title: index === 51 ? "A & <B>" : `Listing ${index}`,
        publishedAt: new Date(Date.UTC(2026, 8, 1, 0, index)).toISOString(),
      })),
    ];
    const response = await GET(new Request("http://localhost/en/feed.xml"), {
      params: Promise.resolve({ locale: "en" }),
    });
    const xml = await response.text();
    expect(response.status).toBe(200);
    expect(xml.match(/<item>/g)).toHaveLength(50);
    expect(xml).not.toContain("unpublished");
    expect(xml.indexOf("listing-51")).toBeLessThan(xml.indexOf("listing-50"));
    expect(xml).toContain("A &amp; &lt;B&gt;");
    expect(xml).toContain("en:feedTitle");
    expect(xml).toContain("<language>en</language>");
    expect(xml).toContain("Tue, 01 Sep 2026 00:51:00 GMT");
  });

  it("merges localized directory pages by reviewed date before applying the 50-item cap", async () => {
    mocks.pages = [
      {
        family: "topic",
        slug: "graphs",
        editorial: {
          reviewedAt: "2026-09-02T00:00:00.000Z",
          copies: {
            en: { title: "Graph guide" },
            ar: { title: "دليل الرسوم" },
          },
        },
      },
    ];
    mocks.rows = Array.from({ length: 50 }, (_, index) => ({
      slug: `listing-${index}`,
      title: `Listing ${index}`,
      publishedAt: new Date(Date.UTC(2026, 8, 1, 0, index)).toISOString(),
    }));
    const response = await GET(new Request("http://localhost/ar/feed.xml"), {
      params: Promise.resolve({ locale: "ar" }),
    });
    const xml = await response.text();
    expect(xml.match(/<item>/g)).toHaveLength(50);
    expect(xml).toContain("دليل الرسوم");
    expect(xml.indexOf("دليل الرسوم")).toBeLessThan(xml.indexOf("Listing 49"));
    expect(xml).not.toContain("listing-0</link>");
    expect(xml).toContain("/ar/topics/graphs");
  });
});
