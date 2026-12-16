/**
 * Lighthouse budget policy, asserted as code.
 *
 * `pnpm lhci` is the slowest gate in CI and the easiest to quietly defang: a
 * dropped URL, a `preset` that turns the mobile run into a second desktop
 * run, or an `error` budget demoted to `warn` all still exit 0. These tests
 * pin the parts of the policy that a passing lhci run cannot vouch for.
 */

import { createRequire } from "node:module";
import { describe, expect, it, vi } from "vitest";

import { GET as sitemap } from "@/app/sitemap.xml/route";
import { sitemapShard } from "@/server/prepkit/seo-sitemap";

vi.mock("@/server/prepkit/seo-discovery", () => ({
  seoEntries: async () => [
    { path: "", family: "pages" },
    { path: "/browse", family: "pages" },
    // The p32 records are installed by the committed
    // `directory-pages.integration.test.ts`, so the measured list can be
    // rebuilt from the repository (prompt 58; the earlier `synthetic-probe`
    // rows lived only in a disposable database).
    { path: "/best/p32-directory-best", family: "programmatic" },
    { path: "/roadmaps/p32-directory-role", family: "roadmaps" },
    { path: "/topics/p32-directory-topic", family: "programmatic" },
    { path: "/companies/p32-directory-company", family: "companies" },
    { path: "/languages/p32-directory-language", family: "programmatic" },
    ...["listing-0", "listing-1", "listing-2", "share-alike"].map((name) => ({
      path: `/listings/p32-directory-${name}`,
      family: "listings",
    })),
    { path: "/legal/privacy", family: "legal" },
  ],
}));
import { siteConfig } from "@/lib/seo/site";

const require = createRequire(import.meta.url);
const desktop = require("../../../lighthouserc.json");
const mobile = require("../../../lighthouserc.mobile.cjs");

type Assertion = [string, { minScore?: number; maxNumericValue?: number }];

type AssertionSet = Record<string, Assertion>;
const desktopMatrices = desktop.ci.assert.assertMatrix as Array<{
  matchingUrlPattern: string;
  assertions: AssertionSet;
}>;
const mobileMatrices = mobile.ci.assert.assertMatrix as typeof desktopMatrices;
const desktopPublic = desktopMatrices[0]!.assertions;
const desktopPrivate = desktopMatrices[2]!.assertions;
const mobilePublic = mobileMatrices[0]!.assertions;
const mobilePrivate = mobileMatrices[2]!.assertions;

const METRICS = [
  "first-contentful-paint",
  "largest-contentful-paint",
  "cumulative-layout-shift",
  "total-blocking-time",
];

/** The surfaces that must stay under a budget. Paths are locale-prefixed. */
const REQUIRED_PATHS = [
  "/en",
  "/en/browse",
  "/en/search",
  "/en/best/p32-directory-best",
  "/en/roadmaps/p32-directory-role",
  "/en/topics/p32-directory-topic",
  "/en/companies/p32-directory-company",
  "/en/languages/p32-directory-language",
  "/en/listings/p32-directory-listing-0",
  "/en/listings/p32-directory-listing-1",
  "/en/listings/p32-directory-listing-2",
  "/en/listings/p32-directory-share-alike",
  "/en/member",
  "/en/member/interviews",
  "/en/legal/privacy",
];

const PRIVATE_PATHS = new Set(["/en/member", "/en/member/interviews"]);
/** Prompt 61 P5.3: the search results page is a `noindex` utility page
 * (canonical `/browse`), measured for speed but never in the sitemap. */
const UTILITY_PATHS = new Set(["/en/search"]);

const urlPaths = (config: typeof desktop): string[] =>
  (config.ci.collect.url as string[]).map((u) => new URL(u).pathname);

describe("lighthouse URL coverage", () => {
  it("the desktop run covers every conversion + programmatic surface", () => {
    expect(urlPaths(desktop)).toEqual(REQUIRED_PATHS);
  });

  it("the mobile run measures exactly the same URLs", () => {
    // Inherited from the desktop config by `require`, so this asserts the
    // inheritance was not replaced by a hand-maintained second list.
    expect(urlPaths(mobile)).toEqual(urlPaths(desktop));
  });

  it("every measured URL is locale-prefixed and every public URL is in the sitemap", async () => {
    // A URL that 308-redirects (unprefixed, or trailing-slash) measures the
    // redirect, not the page — the scores would look fine and mean nothing.
    const index = await (await sitemap()).text();
    const urls = [];
    for (const match of index.matchAll(/<loc>([^<]+)<\/loc>/g)) {
      const location = new URL(match[1] as string);
      if (!location.pathname.startsWith("/sitemaps/")) continue;
      const xml = await (
        await sitemapShard(location.pathname.split("/").at(-1) as string)
      ).text();
      for (const entry of xml.matchAll(/<loc>([^<]+)<\/loc>/g))
        urls.push(new URL(entry[1] as string).pathname);
    }
    const sitemapPaths = new Set(urls);
    for (const path of urlPaths(desktop)) {
      expect(path.endsWith("/"), `trailing slash: ${path}`).toBe(false);
      expect(
        path.startsWith(`/${siteConfig.defaultLocale}`),
        `not locale-prefixed: ${path}`,
      ).toBe(true);
      if (PRIVATE_PATHS.has(path) || UTILITY_PATHS.has(path)) {
        expect(
          sitemapPaths.has(path),
          `private route leaked into sitemap: ${path}`,
        ).toBe(false);
      } else {
        expect(sitemapPaths.has(path), `not in sitemap: ${path}`).toBe(true);
      }
    }
    expect(
      [...PRIVATE_PATHS].every((path) => urlPaths(desktop).includes(path)),
    ).toBe(true);
  });
});

describe("lighthouse form factors", () => {
  it("the desktop config uses the desktop preset", () => {
    expect(desktop.ci.collect.settings.preset).toBe("desktop");
  });

  it("seeds one test-only member session before measuring private routes", () => {
    expect(desktop.ci.collect.puppeteerScript).toBe(
      "scripts/prepkit-lighthouse-auth.cjs",
    );
    expect(desktop.ci.collect.puppeteerLaunchOptions.args).toContain(
      "--no-sandbox",
    );
    expect(mobile.ci.collect.puppeteerScript).toBe(
      desktop.ci.collect.puppeteerScript,
    );
  });

  it("the mobile config is really mobile, not a second desktop run", () => {
    expect(mobile.ci.collect.settings.preset).toBeUndefined();
    expect(mobile.ci.collect.settings.formFactor).toBe("mobile");
    expect(mobile.ci.collect.settings.screenEmulation.mobile).toBe(true);
    expect(mobile.ci.collect.settings.screenEmulation.disabled).toBe(false);
  });

  it("the two runs write to different report directories", () => {
    expect(mobile.ci.upload.outputDir).not.toBe(desktop.ci.upload.outputDir);
  });

  it("both runs identify as Lighthouse to the metadata-blocking bot list", () => {
    // Next streams metadata into the BODY for ordinary user agents and only
    // blocks (emitting <title>/<meta> inside <head>) for the crawlers in its
    // `htmlLimitedBots` regex — which includes `Chrome-Lighthouse`. lhci's
    // default UA has no such token, so every page scored SEO 0.91 on
    // "Document does not have a meta description" while real crawlers saw a
    // perfectly good <head>. Pinning the UA measures what crawlers get.
    for (const config of [desktop, mobile]) {
      expect(config.ci.collect.settings.emulatedUserAgent).toContain(
        "Chrome-Lighthouse",
      );
    }
  });
});

/** Throws rather than returning undefined — a dropped assertion is the bug. */
function assertionFor(
  assertions: Record<string, Assertion>,
  key: string,
): Assertion {
  const found = assertions[key];
  if (!found) throw new Error(`no lighthouse assertion configured for ${key}`);
  return found;
}

describe("lighthouse assertion policy", () => {
  it("uses separate public and authenticated private assertion matrices", () => {
    for (const matrices of [desktopMatrices, mobileMatrices]) {
      expect(matrices).toHaveLength(3);
      expect(matrices[0]!.matchingUrlPattern).toContain("?!en/member");
      expect(matrices[0]!.matchingUrlPattern).toContain("|en/search$");
      expect(matrices[2]!.matchingUrlPattern).toContain("en/member");
      expect(matrices[2]!.assertions["categories:seo"]).toBeUndefined();
      // The noindex search page keeps every budget except the SEO score.
      const search = matrices[1]!;
      expect(search.matchingUrlPattern).toBe(
        "^http://localhost:3150/en/search$",
      );
      const { "categories:seo": seo, ...rest } = matrices[0]!.assertions;
      expect(seo).toBeDefined();
      expect(search.assertions).toEqual(rest);
    }
  });

  it("accessibility stays a hard error everywhere and public SEO stays exact", () => {
    for (const config of [
      desktopPublic,
      desktopPrivate,
      mobilePublic,
      mobilePrivate,
    ]) {
      const [level, options] = assertionFor(config, "categories:accessibility");
      expect(level).toBe("error");
      expect(options.minScore).toBe(0.95);
    }
    for (const config of [desktopPublic, mobilePublic]) {
      const [level, options] = assertionFor(config, "categories:seo");
      expect(level).toBe("error");
      expect(options.minScore).toBe(1);
    }
  });

  it("desktop metric budgets stay at error", () => {
    for (const config of [desktopPublic, desktopPrivate]) {
      for (const metric of METRICS) {
        expect(assertionFor(config, metric)[0], metric).toBe("error");
      }
    }
    const budget = (metric: string) =>
      assertionFor(desktopPublic, metric)[1].maxNumericValue;
    expect(budget("largest-contentful-paint")).toBe(2500);
    expect(budget("cumulative-layout-shift")).toBe(0.1);
    expect(budget("total-blocking-time")).toBe(200);
  });

  it("mobile enforces the same budgets at error in prompt 50", () => {
    for (const config of [mobilePublic, mobilePrivate]) {
      for (const metric of METRICS) {
        const [level, options] = assertionFor(config, metric);
        expect(level, metric).toBe("error");
        expect(
          options.maxNumericValue,
          `${metric} budget drifted from desktop`,
        ).toBe(assertionFor(desktopPublic, metric)[1].maxNumericValue);
      }
    }
  });

  it("keeps every configured assertion at error severity", () => {
    for (const matrices of [desktopMatrices, mobileMatrices]) {
      for (const { assertions } of matrices) {
        for (const [name, [level]] of Object.entries(assertions)) {
          expect(level, name).toBe("error");
        }
      }
    }
  });
});
