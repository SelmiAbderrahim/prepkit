#!/usr/bin/env node
/**
 * Rendered-output guard (prompt 62 V.4).
 *
 *   node scripts/check-prepkit-ssr-output.mjs --base http://127.0.0.1:3000 [--cookie "<session cookie>"]
 *
 * Fetches the server-rendered HTML of every public route (plus each URL in
 * the sitemap shards, capped) and fails when it contains text that must
 * never reach a visitor:
 *
 *   - an unfinished legal placeholder ("Not confirmed by the operator",
 *     "Human review required", "awaiting confirmation");
 *   - a raw `prepkit.` catalog key rendered as text (a missing message).
 *
 * Only visible text and attribute values a person can read (alt, title,
 * aria-label, placeholder, content of meta description) are checked for raw
 * keys, so scripts, JSON-LD and class names never false-positive. The same
 * `findSsrProblems` function runs in the Playwright smoke suite
 * (`e2e/prepkit-ssr-output.spec.ts`), so CI checks every built runtime.
 */
import { fileURLToPath } from "node:url";

export const FORBIDDEN_TEXT = [
  { id: "legal-placeholder", pattern: /Not confirmed by the operator/i },
  { id: "legal-placeholder", pattern: /Human review required/i },
  { id: "legal-placeholder", pattern: /awaiting confirmation/i },
];

/** A dotted PrepKit catalog path, e.g. `prepkit.console.work.fields.publisher`. */
const RAW_KEY = /\bprepkit\.[a-z][A-Za-z0-9-]*(?:\.[A-Za-z0-9_-]+){1,}\b/g;

/**
 * Browser storage names that the cookie notice (`/legal/cookies`) names on
 * purpose. They share the `prepkit.` prefix with catalog paths but are not
 * catalog keys (see `src/lib/prepkit/anonymous-state.ts`).
 */
export const DISCLOSED_STORAGE_NAMES = [
  "prepkit.anon.v1",
  "prepkit.signIn.consumed",
];

/** Public routes checked in every locale (`{locale}` is substituted). */
export const PUBLIC_ROUTES = [
  "/{locale}",
  "/{locale}/search",
  "/{locale}/search?q=system+design",
  "/{locale}/roadmaps",
  "/{locale}/companies",
  "/{locale}/companies/ai-policies",
  "/{locale}/questions",
  "/{locale}/faq",
  "/{locale}/submit",
  "/{locale}/sitemap",
  "/{locale}/legal",
  "/{locale}/legal/terms",
  "/{locale}/legal/privacy",
  "/{locale}/legal/about",
  "/{locale}/legal/contact",
  "/{locale}/legal/sub-processors",
  "/{locale}/legal/attribution",
  "/{locale}/sign-in",
  "/{locale}/this-route-does-not-exist",
];

export const LOCALES = ["en", "es", "fr", "de", "ar", "ru", "zh", "ja"];

function decodeEntities(text) {
  return text
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#x27;|&#39;/g, "'");
}

/** Visible text plus human-readable attribute values of an HTML document. */
export function readableText(html) {
  const withoutCode = html
    .replace(/<script\b[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[\s\S]*?<\/style>/gi, " ")
    .replace(/<template\b[\s\S]*?<\/template>/gi, " ");
  const attributes = [
    ...withoutCode.matchAll(
      /\s(?:alt|title|aria-label|placeholder|aria-description)="([^"]*)"/gi,
    ),
  ].map((match) => match[1]);
  const description = [
    ...withoutCode.matchAll(
      /<meta[^>]+name="description"[^>]+content="([^"]*)"/gi,
    ),
  ].map((match) => match[1]);
  const text = withoutCode.replace(/<[^>]+>/g, " ");
  return decodeEntities([text, ...attributes, ...description].join("\n"));
}

/** Problems in one rendered page; empty when the page is clean. */
export function findSsrProblems(html) {
  const problems = [];
  for (const { id, pattern } of FORBIDDEN_TEXT) {
    const match = pattern.exec(readableText(html));
    if (match) problems.push({ id, excerpt: match[0] });
  }
  const key = [...readableText(html).matchAll(RAW_KEY)].find(
    (match) => !DISCLOSED_STORAGE_NAMES.includes(match[0]),
  );
  if (key) problems.push({ id: "raw-catalog-key", excerpt: key[0] });
  return problems;
}

export function expandRoutes(routes = PUBLIC_ROUTES, locales = LOCALES) {
  return routes.flatMap((route) =>
    locales.map((locale) => route.replaceAll("{locale}", locale)),
  );
}

async function sitemapUrls(base, fetchImpl, limit) {
  const urls = [];
  try {
    const index = await (await fetchImpl(`${base}/sitemap.xml`)).text();
    const shards = [...index.matchAll(/<loc>([^<]+)<\/loc>/g)].map(
      (match) => match[1],
    );
    for (const shard of shards) {
      const xml = await (
        await fetchImpl(`${base}${new URL(shard).pathname}`)
      ).text();
      for (const match of xml.matchAll(/<loc>([^<]+)<\/loc>/g)) {
        urls.push(new URL(match[1]).pathname);
        if (urls.length >= limit) return urls;
      }
    }
  } catch {
    // The route list still runs; a missing sitemap is reported by its own tests.
  }
  return urls;
}

export async function checkSite({
  base,
  cookie,
  fetchImpl = fetch,
  routes = expandRoutes(),
  sitemapLimit = 400,
}) {
  const headers = cookie ? { cookie } : {};
  const extra = await sitemapUrls(base, fetchImpl, sitemapLimit);
  const all = [...new Set([...routes, ...extra])];
  const failures = [];
  for (const path of all) {
    const res = await fetchImpl(`${base}${path}`, {
      headers,
      redirect: "follow",
    });
    const html = await res.text();
    for (const problem of findSsrProblems(html))
      failures.push({ path, ...problem });
  }
  return { checked: all.length, failures };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const arg = (name) => {
    const index = process.argv.indexOf(name);
    return index > -1 ? process.argv[index + 1] : undefined;
  };
  const base = arg("--base");
  if (!base) {
    console.error("--base <origin> is required");
    process.exit(2);
  }
  const result = await checkSite({
    base: base.replace(/\/$/, ""),
    cookie: arg("--cookie"),
    sitemapLimit: Number(arg("--sitemap-limit") ?? 400),
  });
  for (const failure of result.failures)
    console.error(`✖ ${failure.path}: ${failure.id}: ${failure.excerpt}`);
  console.log(
    JSON.stringify({
      checked: result.checked,
      failures: result.failures.length,
    }),
  );
  process.exit(result.failures.length > 0 ? 1 : 0);
}
