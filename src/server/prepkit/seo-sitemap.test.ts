// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  entries: [] as Array<{
    path: string;
    family: string;
    updatedAt?: string;
  }>,
}));

vi.mock("@/server/prepkit/seo-discovery", () => ({
  seoEntries: async () => mocks.entries,
}));

vi.mock("@/lib/prepkit/seo", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/prepkit/seo")>();
  return { ...actual, SITEMAP_PAGE_SIZE: 2 };
});

import { siteConfig } from "@/lib/seo/site";
import {
  sitemapEntry,
  sitemapIndex,
  sitemapShard,
  xmlResponse,
} from "./seo-sitemap";

describe("PrepKit sitemap builders", () => {
  beforeEach(() => {
    mocks.entries = [];
  });

  it("builds type/locale shards, including a second shard at the split boundary", async () => {
    mocks.entries = ["a", "b", "c"].map((slug) => ({
      path: `/listings/${slug}`,
      family: "listings",
    }));
    const xml = await (await sitemapIndex()).text();
    expect(xml).toContain("<sitemapindex");
    expect(xml).toContain("/sitemaps/listings-en-0.xml");
    expect(xml).toContain("/sitemaps/listings-en-1.xml");
    expect(xml).toContain("/image-sitemap.xml");
  });

  it("serializes truthful lastmod and all reciprocal locale alternates", () => {
    const xml = sitemapEntry(
      {
        path: "/listings/a&b",
        family: "listings",
        updatedAt: "2026-09-30T12:00:00.000Z",
      },
      "ar",
    );
    expect(xml).toContain(`<loc>${siteConfig.url}/ar/listings/a&amp;b</loc>`);
    expect(xml).toContain("<lastmod>2026-09-30T12:00:00.000Z</lastmod>");
    for (const locale of siteConfig.locales)
      expect(xml).toContain(
        `hreflang=\"${siteConfig.localeConfigs[locale].tag}\"`,
      );
    expect(xml).toContain('hreflang="x-default"');
  });

  it("returns only the requested bounded slice and rejects malformed or excess shards", async () => {
    mocks.entries = ["a", "b", "c"].map((slug) => ({
      path: `/listings/${slug}`,
      family: "listings",
    }));
    const first = await sitemapShard("listings-en-0.xml");
    const second = await sitemapShard("listings-en-1.xml");
    expect((await first.text()).match(/<url>/g)).toHaveLength(2);
    expect((await second.text()).match(/<url>/g)).toHaveLength(1);
    expect((await sitemapShard("listings-en-2.xml")).status).toBe(404);
    expect((await sitemapShard("private-en-0.xml")).status).toBe(404);
  });

  it("sets XML and no-cache headers", async () => {
    const response = xmlResponse("<root/>");
    expect(response.headers.get("content-type")).toBe(
      "application/xml; charset=utf-8",
    );
    expect(response.headers.get("cache-control")).toBe("no-cache");
    expect(await response.text()).toBe(
      '<?xml version="1.0" encoding="UTF-8"?><root/>',
    );
  });
});
