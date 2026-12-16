#!/usr/bin/env node
// Internal link checker, built on `scripts/lib/crawl-core.mjs`.
//
// It reads robots.txt, walks the sitemap index and every shard, requests
// each sitemap page, collects every same-origin link on those pages, and
// requests each distinct link once. A link passes when it answers 200
// directly or through permanent redirects (301/308) that end in a 200; those
// redirects are listed. A member link passes when, signed out, it
// redirects to the sign-in page and that page answers 200. Anything else
// (4xx, 5xx, a temporary redirect, a redirect loop, an error) fails the run.
//
// Usage:
//   node scripts/link-check.mjs <origin> [--out=<report.json>]
//     [--locales=en,ja] [--concurrency=6] [--max-links=60000]
//
// Read-only: GET requests without cookies or credentials, same origin only.
import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

import {
  CRAWL_LOCALES,
  PRIVATE_PATH,
  anchorHrefs,
  createCrawlClient,
  mapLimit,
} from "./lib/crawl-core.mjs";

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const hit = args.find((arg) => arg.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
};
const positional = args.filter((arg) => !arg.startsWith("--"));
const origin = new URL(positional[0] ?? "http://localhost:3150").origin;
const out = option("out", null);
const locales = option("locales", CRAWL_LOCALES.join(","))
  .split(",")
  .filter(Boolean);
const concurrency = Math.max(1, Number(option("concurrency", "6")) || 6);
const maxLinks = Math.max(1, Number(option("max-links", "60000")) || 60000);

const client = createCrawlClient({
  origin,
  userAgent: "PrepKit-Link-Check",
  allowPrivate: true,
  allowAnyParams: true,
});
const localePath = new RegExp(`^/(?:${locales.join("|")})(?:/|$|\\?)`);
const assetPath = /^\/(?:_next|_vercel)\/|\.[a-z0-9]{2,5}$/i;
const PERMANENT = new Set([301, 308]);

/** Classifies one finished request; `null` means the link is healthy. */
function verdict(url, { response, chain }) {
  const path = new URL(url).pathname;
  const status = response.status;
  if (PRIVATE_PATH.test(path)) {
    // Signed out, a member page redirects to sign-in; the API is skipped.
    const signIn = chain.at(-1)?.to;
    if (status === 200 && (!chain.length || /\/sign-in(?:\?|$)/.test(signIn)))
      return null;
    return `HTTP ${status} after ${chain.map((hop) => hop.status).join(" > ") || "no redirect"}`;
  }
  if (status !== 200) {
    const hops = chain.map((hop) => hop.status).join(" > ");
    return hops ? `HTTP ${status} after ${hops}` : `HTTP ${status}`;
  }
  const temporary = chain.find((hop) => !PERMANENT.has(hop.status));
  if (temporary) return `Temporary redirect ${temporary.status} to a 200`;
  return null;
}

const failures = [];
const redirects = [];
const checked = new Map();
const referrers = new Map();

async function check(url) {
  if (checked.has(url)) return checked.get(url);
  const pending = (async () => {
    try {
      const result = await client.request(url);
      await result.response.body?.cancel();
      const problem = verdict(url, result);
      if (problem) failures.push({ url, problem });
      else if (result.chain.length && !PRIVATE_PATH.test(new URL(url).pathname))
        redirects.push({
          url,
          to: result.url,
          statuses: result.chain.map((hop) => hop.status),
        });
      return result;
    } catch (error) {
      failures.push({ url, problem: error?.message ?? "Request failed" });
      return null;
    }
  })();
  checked.set(url, pending);
  return pending;
}

let sitemapPages = [];
const problems = [];
try {
  const robots = await client.robotsSitemaps();
  if (!robots.length)
    problems.push({ url: origin, message: "robots.txt has no sitemap" });
  const local = robots.map((url) => client.safeUrl(url)).filter(Boolean);
  if (local.length !== robots.length)
    problems.push({ url: origin, message: "Sitemap host differs from origin" });
  const read = await client.readSitemaps(local);
  problems.push(...read.problems);
  sitemapPages = [...read.urls.keys()].filter((url) =>
    localePath.test(new URL(url).pathname),
  );
} catch (error) {
  problems.push({ url: origin, message: error?.message ?? "Sitemap failed" });
}

let pagesDone = 0;
await mapLimit(sitemapPages, concurrency, async (page) => {
  let html = "";
  try {
    const result = await client.request(page);
    const problem = verdict(page, result);
    if (problem) failures.push({ url: page, problem, sitemap: true });
    html = result.response.status === 200 ? await result.response.text() : "";
    if (!html) await result.response.body?.cancel();
    checked.set(page, Promise.resolve(result));
  } catch (error) {
    failures.push({
      url: page,
      problem: error?.message ?? "Request failed",
      sitemap: true,
    });
  }
  for (const href of anchorHrefs(html)) {
    const link = client.safeUrl(href, page);
    if (!link) continue;
    const path = new URL(link).pathname;
    if (assetPath.test(path) || path.startsWith("/api/")) continue;
    if (!referrers.has(link)) referrers.set(link, new Set());
    referrers.get(link).add(page);
  }
  pagesDone += 1;
  if (pagesDone % 250 === 0)
    console.log(`Read ${pagesDone}/${sitemapPages.length} sitemap pages`);
});

const links = [...referrers.keys()].filter((url) => !checked.has(url));
if (links.length > maxLinks)
  problems.push({
    url: origin,
    message: `Link cap reached: ${links.length} > ${maxLinks}`,
  });
await mapLimit(links.slice(0, maxLinks), concurrency, check);

for (const failure of failures)
  failure.referrers = [...(referrers.get(failure.url) ?? [])]
    .sort()
    .slice(0, 5);
failures.sort((a, b) => a.url.localeCompare(b.url));
redirects.sort((a, b) => a.url.localeCompare(b.url));
problems.sort((a, b) => a.url.localeCompare(b.url));

const report = {
  origin,
  locales,
  sitemapPages: sitemapPages.length,
  linksChecked: checked.size,
  failures,
  sitemapProblems: problems,
  permanentRedirects: redirects,
};
if (out) {
  await mkdir(dirname(out), { recursive: true });
  await writeFile(out, `${JSON.stringify(report, null, 2)}\n`);
}
console.log(
  `${sitemapPages.length} sitemap pages; ${checked.size} URLs checked; ` +
    `${redirects.length} permanent redirects; ${failures.length} failures; ` +
    `${problems.length} sitemap problems`,
);
for (const redirect of redirects.slice(0, 50))
  console.log(
    `redirect ${redirect.statuses.join(">")} ${redirect.url} -> ${redirect.to}`,
  );
for (const failure of failures.slice(0, 200)) {
  const from = failure.referrers?.length
    ? ` (from ${failure.referrers[0]})`
    : "";
  console.log(`FAIL ${failure.problem} ${failure.url}${from}`);
}
for (const problem of problems)
  console.log(`SITEMAP ${problem.message} ${problem.url}`);
process.exitCode = failures.length || problems.length ? 1 : 0;
