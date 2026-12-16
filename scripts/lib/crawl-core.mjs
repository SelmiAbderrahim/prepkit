// Read-only HTTP crawl primitives for `scripts/link-check.mjs`. No JavaScript,
// cookies, credentials, form submissions or off-origin requests.
import { JSDOM } from "jsdom";

export const CRAWL_LOCALES = ["en", "es", "fr", "de", "ar", "ru", "zh", "ja"];

/** Member, auth and API paths: never crawled as public pages. */
export const PRIVATE_PATH =
  /\/(?:api|member|console|sign-in|sign-out|session-expired)(?:\/|$)/;

export const SAFE_PARAMS = new Set([
  "q",
  "type",
  "category",
  "topic",
  "role",
  "company",
  "difficulty",
  "price",
  "language",
  "sort",
  "page",
  "cursor",
]);

const REDIRECTS = new Set([301, 302, 303, 307, 308]);

/**
 * Crawl helpers bound to one origin. `allowPrivate` lets the link checker
 * follow a member link to its sign-in redirect without crawling it.
 */
export function createCrawlClient({
  origin,
  userAgent = "PrepKit-SEO-Crawl Chrome-Lighthouse",
  timeoutMs = 30000,
  allowPrivate = false,
  allowAnyParams = false,
}) {
  const safeUrl = (value, base = origin) => {
    try {
      const url = new URL(value, base);
      if (
        url.origin !== origin ||
        url.username ||
        url.password ||
        (!allowPrivate && PRIVATE_PATH.test(url.pathname))
      )
        return null;
      if (
        !allowAnyParams &&
        [...url.searchParams.keys()].some((key) => !SAFE_PARAMS.has(key))
      )
        return null;
      url.hash = "";
      return url.href;
    } catch {
      return null;
    }
  };

  /** Follows same-origin redirects by hand and records every hop. */
  async function request(initialUrl, { method = "GET" } = {}) {
    let url = initialUrl;
    const chain = [];
    for (let hop = 0; hop < 6; hop++) {
      const response = await fetch(url, {
        method,
        redirect: "manual",
        signal: AbortSignal.timeout(timeoutMs),
        headers: {
          "User-Agent": userAgent,
          Accept: "text/html,application/xml",
        },
      });
      if (!REDIRECTS.has(response.status)) return { response, chain, url };
      const next = safeUrl(response.headers.get("location"), url);
      chain.push({ status: response.status, from: url, to: next });
      await response.body?.cancel();
      if (!next) return { response, chain, url };
      url = next;
    }
    throw new Error("redirect limit exceeded");
  }

  /**
   * Every `<loc>` of a sitemap index and its shards, with the hreflang
   * alternates each entry declares. Problems are returned, not thrown.
   */
  async function readSitemaps(entryUrls) {
    const seen = new Set();
    const urls = new Map();
    const problems = [];
    async function visit(url) {
      if (seen.has(url)) return;
      seen.add(url);
      const { response, chain } = await request(url);
      if (response.status !== 200 || chain.length) {
        problems.push({ url, message: "Sitemap is not a direct HTTP 200" });
        return;
      }
      const doc = new JSDOM(await response.text(), { contentType: "text/xml" })
        .window.document;
      if (doc.querySelector("sitemapindex")) {
        for (const node of doc.querySelectorAll("sitemap > loc")) {
          const child = safeUrl(node.textContent);
          if (!child) {
            problems.push({ url, message: "Off-origin sitemap" });
            continue;
          }
          await visit(child);
        }
        return;
      }
      const entries = [...doc.querySelectorAll("urlset > url")];
      if (entries.length >= 50000)
        problems.push({ url, message: "Sitemap exceeds shard limit" });
      for (const entry of entries) {
        const loc = safeUrl(entry.querySelector("loc")?.textContent);
        if (!loc) {
          problems.push({ url, message: "Unsafe or private sitemap URL" });
          continue;
        }
        const alternates = Object.fromEntries(
          [...entry.getElementsByTagName("xhtml:link")].map((node) => [
            node.getAttribute("hreflang"),
            node.getAttribute("href"),
          ]),
        );
        // An image sitemap may repeat the page URL without hreflang.
        if (!urls.has(loc) || Object.keys(alternates).length)
          urls.set(loc, alternates);
      }
    }
    for (const url of entryUrls) await visit(url);
    return { urls, sitemaps: [...seen].sort(), problems };
  }

  /** Sitemap URLs listed in robots.txt, resolved against this origin. */
  async function robotsSitemaps() {
    const robots = await (
      await fetch(`${origin}/robots.txt`, {
        signal: AbortSignal.timeout(timeoutMs),
      })
    ).text();
    return [...robots.matchAll(/^Sitemap:\s*(\S+)/gim)].map(
      (match) => match[1],
    );
  }

  return { safeUrl, request, readSitemaps, robotsSitemaps };
}

/** `href` values of every anchor in server HTML, without a DOM. */
export function anchorHrefs(html) {
  const values = [];
  const pattern = /<a\b[^>]*?\shref\s*=\s*("([^"]*)"|'([^']*)')/gi;
  for (const match of html.matchAll(pattern)) {
    const raw = match[2] ?? match[3] ?? "";
    values.push(
      raw
        .replaceAll("&amp;", "&")
        .replaceAll("&quot;", '"')
        .replaceAll("&#x27;", "'")
        .replaceAll("&#39;", "'"),
    );
  }
  return values;
}

/** Runs `worker` over `items` with at most `limit` in flight. */
export async function mapLimit(items, limit, worker) {
  const results = new Array(items.length);
  let next = 0;
  async function run() {
    while (next < items.length) {
      const index = next++;
      results[index] = await worker(items[index], index);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, run));
  return results;
}
