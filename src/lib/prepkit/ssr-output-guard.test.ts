// @vitest-environment node
import { describe, expect, it } from "vitest";

import {
  checkSite,
  expandRoutes,
  findSsrProblems,
  readableText,
} from "../../../scripts/check-prepkit-ssr-output.mjs";

describe("rendered-output guard (prompt 62 V.4)", () => {
  it("passes clean pages and ignores keys inside scripts and JSON-LD", () => {
    const html = `<html><head><meta name="description" content="Interview prep">
      <script type="application/ld+json">{"x":"prepkit.ui.search.placeholder"}</script>
      <script>self.__next_f.push(["prepkit.shell.nav.home"])</script></head>
      <body class="prepkit.root"><h1>Find resources</h1></body></html>`;
    expect(findSsrProblems(html)).toEqual([]);
  });

  it("flags a raw catalog key in visible text and readable attributes", () => {
    expect(
      findSsrProblems("<label>prepkit.console.work.fields.publisher</label>"),
    ).toEqual([
      {
        id: "raw-catalog-key",
        excerpt: "prepkit.console.work.fields.publisher",
      },
    ]);
    expect(
      findSsrProblems(
        '<button aria-label="prepkit.ui.popover.close"></button>',
      ),
    ).toHaveLength(1);
  });

  it("does not flag the browser storage names the cookie notice discloses", () => {
    // /legal/cookies names these keys on purpose (src/lib/prepkit/anonymous-state.ts).
    const notice =
      "<p>PrepKit stores drafts in prepkit.anon.v1.* for 7 days and used-link fingerprints in prepkit.signIn.consumed.</p>";
    expect(findSsrProblems(notice)).toEqual([]);
    // A real raw key next to a disclosed name is still found.
    expect(
      findSsrProblems(`${notice}<p>prepkit.legal.cookies.title</p>`),
    ).toEqual([
      { id: "raw-catalog-key", excerpt: "prepkit.legal.cookies.title" },
    ]);
  });

  it("flags legal placeholders", () => {
    expect(
      findSsrProblems("<dd>Not confirmed by the operator</dd>").map(
        (p) => p.id,
      ),
    ).toEqual(["legal-placeholder"]);
  });

  it("decodes entities and drops markup", () => {
    expect(readableText("<p>A&amp;B&nbsp;<b>C</b></p>")).toMatch(/A&B\s+C/);
  });

  it("expands every route for all 8 locales and checks sitemap URLs too", async () => {
    expect(expandRoutes(["/{locale}/x"])).toHaveLength(8);
    const pages: Record<string, string> = {
      "/sitemap.xml":
        "<sitemapindex><sitemap><loc>https://site.invalid/sitemaps/0</loc></sitemap></sitemapindex>",
      "/sitemaps/0":
        "<urlset><url><loc>https://site.invalid/en/legal/contact</loc></url></urlset>",
      "/en": "<h1>Home</h1>",
      "/en/legal/contact": "<dd>Human review required: …</dd>",
    };
    const fetchImpl = (async (url: string) => {
      const path = new URL(url).pathname;
      return { text: async () => pages[path] ?? "<h1>ok</h1>" };
    }) as unknown as typeof fetch;
    const result = await checkSite({
      base: "https://site.invalid",
      fetchImpl,
      routes: ["/en"],
    });
    expect(result.checked).toBe(2);
    expect(result.failures).toEqual([
      {
        path: "/en/legal/contact",
        id: "legal-placeholder",
        excerpt: "Human review required",
      },
    ]);
  });
});
