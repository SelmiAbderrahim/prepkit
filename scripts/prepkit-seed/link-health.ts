import { lookup } from "node:dns/promises";
import https from "node:https";
import { isIP } from "node:net";
import { sql } from "drizzle-orm";
import {
  isPermanentlyLinkOnly,
  safePublicHttpsUrl,
} from "../../src/lib/prepkit/ingestion";
import { SOURCE_REPOSITORY_REGISTRY } from "../../src/lib/prepkit/registries";
import type { DB } from "../../src/server/db/client";
import { seedLinkChecks } from "../../src/server/db/schema";
import {
  type DomainDecision,
  approvedPath,
  canonicalUrl,
} from "./seed-evidence";

export type LinkResult = {
  url: string;
  checkedAt: Date;
  status: "healthy" | "moved" | "broken" | "unverified";
  httpStatus: number | null;
  reviewRequired: boolean;
};
/** One wall-clock budget per link covering DNS, connect, and response
 * headers (prompt 56, PK55-011); the socket timer alone is only an
 * inactivity limit and DNS ran outside it. */
export const LINK_CHECK_DEADLINE_MS = 10_000;

/** DNS is checked and the chosen address is pinned to the socket. Redirects are
 * reported for review, never followed; HEAD never downloads a page body. */
export async function checkLink(
  raw: string,
  decisions: DomainDecision[],
  now = new Date(),
): Promise<LinkResult> {
  const url = canonicalUrl(raw);
  const target = new URL(url);
  const result: LinkResult = {
    url,
    checkedAt: now,
    status: "unverified",
    httpStatus: null,
    reviewRequired: true,
  };
  const p = decisions.find((d) => d.host === target.hostname);
  if (
    !p ||
    p.decision !== "facts-only" ||
    !p.approvedPaths.some((prefix) =>
      approvedPath(target.pathname, prefix, p.exactPaths),
    ) ||
    isPermanentlyLinkOnly({ url }) ||
    now.getTime() - Date.parse(p.checkedAt) < 0 ||
    now.getTime() - Date.parse(p.checkedAt) > 30 * 86400000
  )
    return result;
  return probeLink(target, result);
}

const clearedSources = new Set(
  SOURCE_REPOSITORY_REGISTRY.filter((source) =>
    ["EMBED_WITH_ATTRIBUTION", "SHARE_ALIKE_SECTION"].includes(
      source.classification,
    ),
  ).map((source) => source.id as string),
);

/** HEAD-only checks for outbound references in approved licensed repositories.
 * This does not authorize acquiring content from the linked website. OD-3X-03
 * item 4 permits a guarded GET only when a host refuses HEAD: the response is
 * destroyed at the status line, so no body is read or stored. */
export async function checkRepositoryLink(
  raw: string,
  sourceId: string,
  now = new Date(),
  method: "HEAD" | "GET" = "HEAD",
): Promise<LinkResult> {
  if (!clearedSources.has(sourceId)) throw new Error("unapproved-repository");
  const url = canonicalUrl(raw);
  const result: LinkResult = {
    url,
    checkedAt: now,
    status: "unverified",
    httpStatus: null,
    reviewRequired: true,
  };
  if (isPermanentlyLinkOnly({ url })) return result;
  return probeLink(new URL(url), result, method);
}

async function probeLink(
  target: URL,
  result: LinkResult,
  method: "HEAD" | "GET" = "HEAD",
): Promise<LinkResult> {
  const deadline = AbortSignal.timeout(LINK_CHECK_DEADLINE_MS);
  try {
    const addresses = (
      await Promise.race([
        lookup(target.hostname, {
          all: true,
          verbatim: true,
        }),
        new Promise<never>((_, reject) =>
          deadline.addEventListener("abort", () =>
            reject(new Error("link-timeout")),
          ),
        ),
      ])
    ).filter((a) => isIP(a.address) === 4);
    if (
      !addresses.length ||
      addresses.some((a) => !safePublicHttpsUrl(`https://${a.address}/`))
    )
      return result;
    const address = addresses[0];
    if (!address) return result;
    const status = await new Promise<number>((resolve, reject) => {
      const req = https.request(
        target,
        {
          method,
          agent: false,
          signal: deadline,
          family: 4,
          servername: target.hostname,
          headers: { "User-Agent": "PrepKit-LinkHealth/1.0" },
          lookup: (_host, _options, callback) =>
            callback(null, address.address, 4),
        },
        (res) => {
          const code = res.statusCode ?? 0;
          res.destroy();
          resolve(code);
        },
      );
      req.setTimeout(10000, () => req.destroy(new Error("link-timeout")));
      req.on("error", () => reject(new Error("link-network")));
      req.end();
    });
    result.httpStatus = status;
    result.status =
      status >= 200 && status < 300
        ? "healthy"
        : status >= 300 && status < 400
          ? "moved"
          : status === 404 || status === 410
            ? "broken"
            : "unverified";
    result.reviewRequired = result.status !== "healthy";
  } catch {
    /* Network/DNS failures remain explicitly unverified. */
  }
  return result;
}
export async function linkHealth(
  db: DB,
  urls: string[],
  decisions: DomainDecision[],
  now = new Date(),
) {
  const counts = new Map<string, number>();
  const results: LinkResult[] = [];
  const canonical: string[] = [];
  for (const raw of urls) {
    try {
      canonical.push(canonicalUrl(raw));
    } catch {
      /* Unsafe URLs are never sent to the network or logged. */
    }
  }
  const history = await db
    .select({
      url: seedLinkChecks.url,
      checkedAt: sql<string>`max(${seedLinkChecks.checkedAt})`,
    })
    .from(seedLinkChecks)
    .groupBy(seedLinkChecks.url);
  const latest = new Map(
    history.map((r) => [r.url, new Date(r.checkedAt).getTime()]),
  );
  // Oldest first means domain/global caps do not starve the same later URLs forever.
  const ordered = [...new Set(canonical)].sort(
    (a, b) => (latest.get(a) ?? 0) - (latest.get(b) ?? 0) || a.localeCompare(b),
  );
  for (const url of ordered.slice(0, 500)) {
    const host = new URL(url).hostname;
    const policy = decisions.find((d) => d.host === host);
    const count = counts.get(host) ?? 0;
    if (!policy || policy.decision !== "facts-only") {
      const result: LinkResult = {
        url,
        checkedAt: now,
        status: "unverified",
        httpStatus: null,
        reviewRequired: true,
      };
      await db.insert(seedLinkChecks).values(result).onConflictDoNothing();
      results.push(result);
      continue;
    }
    if (count >= Math.min(20, policy.pageCap)) continue;
    if (count > 0)
      await new Promise((resolve) =>
        setTimeout(resolve, policy?.delayMs ?? 1000),
      );
    counts.set(host, count + 1);
    const result = await checkLink(url, decisions, now);
    await db.insert(seedLinkChecks).values(result).onConflictDoNothing();
    results.push(result);
  }
  return results;
}
