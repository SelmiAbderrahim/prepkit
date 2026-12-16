import AxeBuilder from "@axe-core/playwright";
import { JSDOM } from "jsdom";
import { expect, test } from "./support/test";

const tags = ["en", "es", "fr", "de", "ar", "ru", "zh-Hans", "ja", "x-default"];
const representative = [
  "",
  "/browse",
  "/best/p32-directory-best",
  "/roadmaps/p32-directory-role",
  "/topics/p32-directory-topic",
  "/companies/p32-directory-company",
  "/languages/p32-directory-language",
  "/listings/p32-directory-listing-0",
  "/questions/p32-directory-question-0",
  "/legal/privacy",
] as const;

function metadata(html: string) {
  const dom = new JSDOM(html);
  const doc = dom.window.document;
  const meta = (name: string) =>
    doc
      .querySelector(`meta[name="${name}"],meta[property="${name}"]`)
      ?.getAttribute("content") ?? "";
  const result = {
    h1: doc.querySelectorAll("h1").length,
    canonical:
      doc.head.querySelector('link[rel="canonical"]')?.getAttribute("href") ??
      "",
    hreflang: Object.fromEntries(
      [...doc.head.querySelectorAll('link[rel="alternate"][hreflang]')].map(
        (node) => [
          node.getAttribute("hreflang") ?? "",
          node.getAttribute("href") ?? "",
        ],
      ),
    ),
    title: doc.title,
    description: meta("description"),
    robots: meta("robots"),
    social: [
      "og:title",
      "og:description",
      "og:url",
      "og:image",
      "twitter:card",
      "twitter:title",
      "twitter:description",
      "twitter:image",
    ].map(meta),
    image: meta("og:image"),
    jsonld: [...doc.querySelectorAll('script[type="application/ld+json"]')].map(
      (node) => JSON.parse(node.textContent ?? "null"),
    ),
  };
  dom.window.close();
  return result;
}

for (const locale of ["en", "ar"] as const) {
  test(`@prepkit-seo @a11y ${locale} representative route metadata, structured data and reachable cards`, async ({
    page,
    request,
    baseURL,
  }) => {
    test.setTimeout(180_000);
    for (const path of representative) {
      const response = await page.goto(`/${locale}${path}`, {
        waitUntil: "domcontentloaded",
      });
      expect(response?.status(), path).toBe(200);
      await expect(page.locator("html")).toHaveAttribute(
        "dir",
        locale === "ar" ? "rtl" : "ltr",
      );
      await expect(page.locator("h1"), path).toHaveCount(1);
      const current = metadata(await page.content());
      expect(current.canonical).toBe(`${baseURL}/${locale}${path}`);
      expect(Object.keys(current.hreflang).sort()).toEqual([...tags].sort());
      expect(current.title).toBeTruthy();
      expect(current.description).toBeTruthy();
      expect(current.social.every(Boolean)).toBe(true);
      expect(current.jsonld.length).toBeGreaterThan(0);
      expect(
        current.jsonld.flatMap((value) => JSON.stringify(value)),
      ).not.toContain('"JobPosting"');
      const image = await request.get(current.image);
      expect(image.status(), `${path} OG image`).toBe(200);
      expect(image.headers()["content-type"]).toMatch(/^image\//);
    }
    const axe = await new AxeBuilder({ page }).analyze();
    expect(axe.violations).toEqual([]);
  });
}

test("@prepkit-seo deterministic sitemap crawl has no orphan, depth, metadata, canonical, link, or hreflang defect", async ({
  request,
  baseURL,
}) => {
  test.setTimeout(300_000);
  const index = await request.get("/sitemap.xml");
  expect(index.status()).toBe(200);
  const shardUrls = [
    ...(await index.text()).matchAll(/<loc>([^<]+\/sitemaps\/[^<]+)<\/loc>/g),
  ].map((match) => match[1] as string);
  const sitemapUrls = new Set<string>();
  for (const shard of shardUrls) {
    const response = await request.get(shard, { maxRedirects: 0 });
    expect(response.status(), shard).toBe(200);
    for (const match of (await response.text()).matchAll(
      /<url><loc>([^<]+)<\/loc>/g,
    )) {
      const value = (match[1] as string).replaceAll("&amp;", "&");
      if (/\/(en|ar)(\/|$)/.test(new URL(value).pathname))
        sitemapUrls.add(value);
    }
  }
  const records = new Map<
    string,
    ReturnType<typeof metadata> & { links: string[] }
  >();
  for (const url of [...sitemapUrls].sort()) {
    const response = await request.get(url, { maxRedirects: 0 });
    expect(response.status(), url).toBe(200);
    const html = await response.text();
    const dom = new JSDOM(html);
    const links = [...dom.window.document.querySelectorAll("a[href]")]
      .map((node) => new URL(node.getAttribute("href") ?? "", url).href)
      .filter((href) => sitemapUrls.has(href));
    dom.window.close();
    records.set(url, { ...metadata(html), links });
  }
  for (const locale of ["en", "ar"] as const) {
    const seenTitles = new Set<string>();
    const seenDescriptions = new Set<string>();
    const home = `${baseURL}/${locale}`;
    const depth = new Map([[home, 0]]);
    const queue = [home];
    for (let cursor = 0; cursor < queue.length; cursor += 1) {
      const url = queue[cursor] as string;
      for (const link of records.get(url)?.links ?? []) {
        if (!depth.has(link)) {
          depth.set(link, (depth.get(url) ?? 0) + 1);
          queue.push(link);
        }
      }
    }
    for (const [url, record] of records) {
      if (!new URL(url).pathname.startsWith(`/${locale}`)) continue;
      expect(record.h1, url).toBe(1);
      expect(record.canonical, url).toBe(url);
      expect(record.robots, url).not.toMatch(/noindex/i);
      expect(seenTitles.has(record.title), `duplicate title: ${url}`).toBe(
        false,
      );
      expect(
        seenDescriptions.has(record.description),
        `duplicate description: ${url}`,
      ).toBe(false);
      seenTitles.add(record.title);
      seenDescriptions.add(record.description);
      expect(depth.get(url), `orphan: ${url}`).toBeDefined();
      expect(depth.get(url), `depth: ${url}`).toBeLessThanOrEqual(3);
      expect(Object.keys(record.hreflang).sort(), url).toEqual(
        [...tags].sort(),
      );
      for (const other of ["en", "ar"] as const) {
        const alternate = record.hreflang[other];
        expect(alternate, `${url} -> ${other}`).toBeTruthy();
        if (!alternate)
          throw new Error(`Missing ${other} alternate for ${url}`);
        expect(
          records.get(alternate)?.hreflang,
          `${url} reciprocal ${other}`,
        ).toEqual(record.hreflang);
      }
    }
  }
});

test("@prepkit-seo status, facets and discovery endpoints are truthful", async ({
  request,
}) => {
  for (const path of ["/anything.txt", "/en/listings/seo-missing"]) {
    const response = await request.get(path, { maxRedirects: 0 });
    expect(response.status(), path).toBe(404);
    const page = metadata(await response.text());
    expect(page.h1).toBe(1);
    expect(page.robots).toMatch(/noindex/i);
  }
  expect(
    (await request.get("/en/generator/nested", { maxRedirects: 0 })).status(),
  ).toBe(404);
  expect((await request.get("/en/login", { maxRedirects: 0 })).status()).toBe(
    301,
  );
  const facet = await request.get("/en/browse?type=course&sort=newest", {
    maxRedirects: 0,
  });
  expect(facet.status()).toBe(200);
  expect(facet.headers()["x-robots-tag"]).toMatch(/noindex, follow/i);
  expect(metadata(await facet.text()).canonical).toBe(
    `${new URL(facet.url()).origin}/en/browse`,
  );
  for (const path of [
    "/llms.txt",
    "/en/sitemap",
    "/.well-known/security.txt",
  ]) {
    expect((await request.get(path)).status(), path).toBe(200);
  }
});
