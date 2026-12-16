// @vitest-environment node
import { describe, expect, it } from "vitest";

import { siteConfig } from "@/lib/seo/site";
import { GET } from "./route";

describe("first-party image sitemap", () => {
  it("contains one reachable card URL per locale and no publisher artwork", async () => {
    const response = GET();
    const xml = await response.text();
    expect(xml.match(/<image:image>/g)).toHaveLength(siteConfig.locales.length);
    for (const locale of siteConfig.locales) {
      expect(xml).toContain(`<loc>${siteConfig.url}/${locale}</loc>`);
      expect(xml).toContain(
        `<image:loc>${siteConfig.url}/${locale}/og</image:loc>`,
      );
    }
    expect(xml).not.toMatch(/roadmap\.sh|neetcode|github\.com/i);
  });
});
