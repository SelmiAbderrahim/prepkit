// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

import { siteConfig } from "@/lib/seo/site";

import { sitemapShard } from "@/server/prepkit/seo-sitemap";
import { GET, revalidate } from "./route";
vi.mock("@/server/prepkit/seo-discovery", () => ({
  seoEntries: async () =>
    ["", "/submit", "/newsletter"].map((path) => ({ path, family: "pages" })),
}));

describe("PrepKit cutover sitemap", () => {
  it("contains only the three public paths in all locales with x-default", async () => {
    const response = await GET();
    const index = await response.text();
    const shards = [
      ...index.matchAll(
        /<loc>[^<]+\/sitemaps\/(pages-[a-z]{2}-0\.xml)<\/loc>/g,
      ),
    ].map((match) => match[1] as string);
    const xml = (
      await Promise.all(
        shards.map(async (shard) => (await sitemapShard(shard)).text()),
      )
    ).join("");
    expect(response.headers.get("content-type")).toContain("application/xml");
    expect(xml.match(/<url>/g) ?? []).toHaveLength(24);
    for (const locale of siteConfig.locales) {
      for (const path of ["", "/submit", "/newsletter"]) {
        expect(xml).toContain(`<loc>${siteConfig.url}/${locale}${path}</loc>`);
      }
    }
    expect(xml).toContain('hreflang="x-default"');
    expect(xml).not.toMatch(/generator|pricing|checkout/i);
    expect(revalidate).toBe(0);
  });
});
