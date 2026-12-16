import "server-only";

import { createHash } from "node:crypto";
import { promises as dns } from "node:dns";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import { and, asc, eq, isNotNull, lte } from "drizzle-orm";

import type { DB } from "@/server/db/client";
import { moderationEvents, submissions } from "@/server/db/schema";

const DEFAULT_TIMEOUT_MS = 5_000;
/** One wall-clock budget for DNS, every redirect hop, headers, and body. */
const DEFAULT_TOTAL_TIMEOUT_MS = 15_000;
/** Outbound badge fetches running at once in this process. */
const MAX_CONCURRENT_FETCHES = 4;
const DEFAULT_MAX_BYTES = 1_000_000;
const DEFAULT_MAX_REDIRECTS = 3;
export const BADGE_RECHECK_MS = 7 * 24 * 60 * 60 * 1000;
export const BADGE_RETRY_MS = 24 * 60 * 60 * 1000;

type LookupAddress = { address: string; family: 4 | 6 };

/** Expand any valid textual IPv6 address to its eight 16-bit groups. */
function ipv6Groups(address: string): number[] | null {
  let value = address.toLowerCase();
  const zone = value.indexOf("%");
  if (zone !== -1) value = value.slice(0, zone);
  // An embedded dotted IPv4 tail becomes the last two groups.
  const dotted = /^(.*:)(\d+\.\d+\.\d+\.\d+)$/.exec(value);
  if (dotted?.[1] && dotted[2]) {
    if (net.isIP(dotted[2]) !== 4) return null;
    const [a, b, c, d] = dotted[2].split(".").map(Number) as [
      number,
      number,
      number,
      number,
    ];
    value = `${dotted[1]}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }
  const halves = value.split("::");
  if (halves.length > 2) return null;
  const parse = (part: string | undefined) =>
    part ? part.split(":").map((group) => Number.parseInt(group, 16)) : [];
  const head = parse(halves[0]);
  const tail = parse(halves[1]);
  const missing = 8 - head.length - tail.length;
  if (halves.length === 1 ? missing !== 0 : missing < 1) return null;
  const groups = [...head, ...Array<number>(missing).fill(0), ...tail];
  return groups.every((group) => Number.isInteger(group) && group <= 0xffff)
    ? groups
    : null;
}

function isPublicIpv4(address: string): boolean {
  const [a, b, c] = address.split(".").map(Number) as [
    number,
    number,
    number,
    number,
  ];
  return !(
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 0 && c === 0) ||
    (a === 192 && b === 0 && c === 2) ||
    (a === 192 && b === 88 && c === 99) ||
    (a === 192 && b === 168) ||
    (a === 198 && (b === 18 || b === 19)) ||
    (a === 198 && b === 51 && c === 100) ||
    (a === 203 && b === 0 && c === 113) ||
    a >= 224
  );
}

/**
 * Accept only globally routable unicast destinations (prompt 56, PK55-011).
 *
 * IPv4 rejects private, loopback, link-local, shared, test, benchmarking,
 * relay, multicast, and reserved space. IPv6 is parsed to its eight groups,
 * so every textual form of the same address gets the same answer, and only
 * global unicast `2000::/3` passes, minus IETF protocol assignments
 * (`2001::/23`, which includes Teredo), documentation (`2001:db8::/32`,
 * `3fff::/20`), and 6to4 (`2002::/16`). IPv4-mapped addresses are judged
 * as the IPv4 they carry; NAT64 (`64:ff9b::/96`, `64:ff9b:1::/48`),
 * IPv4-compatible, loopback, and every other prefix outside `2000::/3`
 * fail closed.
 */
export function isPublicAddress(address: string): boolean {
  const family = net.isIP(address);
  if (family === 4) return isPublicIpv4(address);
  if (family !== 6) return false;
  const groups = ipv6Groups(address);
  if (!groups) return false;
  const [g0, g1] = groups as [number, number];
  if (
    groups.slice(0, 5).every((group) => group === 0) &&
    groups[5] === 0xffff
  ) {
    const high = groups[6] as number;
    const low = groups[7] as number;
    return isPublicIpv4(`${high >> 8}.${high & 255}.${low >> 8}.${low & 255}`);
  }
  if (g0 < 0x2000 || g0 > 0x3fff) return false;
  if (g0 === 0x2001 && g1 < 0x0200) return false;
  if (g0 === 0x2001 && g1 === 0x0db8) return false;
  if (g0 === 0x2002) return false;
  if (g0 === 0x3fff && g1 < 0x1000) return false;
  return true;
}

function attribute(source: string, name: string): string | null {
  const match = new RegExp(
    `(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`,
    "i",
  ).exec(source);
  return match ? String(match[1] ?? match[2] ?? match[3]) : null;
}

export function containsPrepkitBadge(
  html: string,
  canonicalUrl: string,
): boolean {
  const canonical = new URL(canonicalUrl);
  for (const match of html.matchAll(/<a\b([^>]*)>/gi)) {
    const attrs = match[1] || "";
    if (!/(?:^|\s)data-prepkit-badge(?:\s|=|$)/i.test(attrs)) continue;
    const href = attribute(attrs, "href");
    if (!href) continue;
    let destination: URL;
    try {
      destination = new URL(href);
    } catch {
      continue;
    }
    const rel = new Set(
      (attribute(attrs, "rel") ?? "")
        .toLowerCase()
        .split(/\s+/)
        .filter(Boolean),
    );
    if (destination.host === canonical.host && !rel.has("nofollow"))
      return true;
  }
  return false;
}

type FetchOptions = {
  /** Socket inactivity limit for one request. */
  timeoutMs?: number;
  /** Total wall-clock limit for the whole verification (PK55-011). */
  totalTimeoutMs?: number;
  maxBytes?: number;
  maxRedirects?: number;
  lookup?: (hostname: string) => Promise<LookupAddress[]>;
  allowPrivateTestAddresses?: boolean;
  allowSelfSignedTestCertificate?: boolean;
};

/** Reject with `timeout` once the absolute deadline passes. */
function beforeDeadline<T>(work: Promise<T>, deadline: number): Promise<T> {
  const remaining = deadline - Date.now();
  if (remaining <= 0) return Promise.reject(new Error("timeout"));
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    work,
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("timeout")), remaining);
    }),
  ]).finally(() => clearTimeout(timer));
}

async function resolvePublic(
  hostname: string,
  opts: FetchOptions,
  deadline: number = Date.now() +
    (opts.totalTimeoutMs ?? DEFAULT_TOTAL_TIMEOUT_MS),
): Promise<[LookupAddress, ...LookupAddress[]]> {
  const literalFamily = net.isIP(hostname);
  const addresses = literalFamily
    ? [{ address: hostname, family: literalFamily as 4 | 6 }]
    : await beforeDeadline(
        (
          opts.lookup ??
          (async (host) => {
            const resolved = await dns.lookup(host, { all: true });
            return resolved
              .filter((entry) => entry.family === 4 || entry.family === 6)
              .map((entry) => ({
                address: entry.address,
                family: entry.family as 4 | 6,
              }));
          })
        )(hostname),
        deadline,
      );
  if (!addresses.length) throw new Error("dns_empty");
  const allowPrivate =
    opts.allowPrivateTestAddresses === true &&
    process.env.NODE_ENV !== "production";
  if (
    !allowPrivate &&
    addresses.some((entry) => !isPublicAddress(entry.address))
  ) {
    throw new Error("private_address");
  }
  return addresses as [LookupAddress, ...LookupAddress[]];
}

export async function assertPublicSubmissionUrl(
  value: string,
  opts: FetchOptions = {},
): Promise<void> {
  const url = new URL(value);
  if (url.protocol !== "https:" || url.username || url.password) {
    throw new Error("https_required");
  }
  await resolvePublic(url.hostname, opts);
}

async function requestOnce(
  url: URL,
  opts: FetchOptions,
  deadline: number,
): Promise<{
  status: number;
  location: string | null;
  contentType: string;
  body: string;
}> {
  if (
    url.protocol !== "https:" &&
    !(opts.allowPrivateTestAddresses && url.protocol === "http:")
  ) {
    throw new Error("https_required");
  }
  if (url.username || url.password) throw new Error("credentials_forbidden");
  const addresses = await resolvePublic(url.hostname, opts, deadline);
  const [selected] = addresses;
  const transport = url.protocol === "https:" ? https : http;
  return new Promise((resolve, reject) => {
    let settled = false;
    // Absolute cut-off: a trickled response cannot outlive the budget the
    // way it outlives the inactivity timer below.
    const hardStop = setTimeout(
      () => {
        fail(new Error("timeout"));
        request.destroy();
      },
      Math.max(0, deadline - Date.now()),
    );
    const fail = (error: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(hardStop);
      reject(error);
    };
    const request = transport.request(
      url,
      {
        method: "GET",
        headers: {
          accept: "text/html,application/xhtml+xml",
          "accept-encoding": "identity",
          "user-agent": "PrepKitBadgeVerifier/1.0",
        },
        lookup: (_hostname, options, callback) => {
          if (options.all) {
            callback(null, [selected]);
            return;
          }
          callback(null, selected.address, selected.family);
        },
        rejectUnauthorized: !(
          opts.allowSelfSignedTestCertificate &&
          process.env.NODE_ENV !== "production"
        ),
      },
      (response) => {
        const contentEncoding = String(
          response.headers["content-encoding"] ?? "identity",
        ).toLowerCase();
        if (contentEncoding !== "identity") {
          fail(new Error("compressed_response"));
          response.destroy();
          request.destroy();
          return;
        }
        const chunks: Buffer[] = [];
        let size = 0;
        response.on("data", (chunk: Buffer) => {
          size += chunk.length;
          if (size > (opts.maxBytes ?? DEFAULT_MAX_BYTES)) {
            fail(new Error("response_too_large"));
            response.destroy();
            request.destroy();
            return;
          }
          chunks.push(chunk);
        });
        response.on("end", () => {
          if (settled) return;
          settled = true;
          clearTimeout(hardStop);
          resolve({
            status: response.statusCode ?? 0,
            location: response.headers.location ?? null,
            contentType: String(response.headers["content-type"] ?? ""),
            body: Buffer.concat(chunks).toString("utf8"),
          });
        });
      },
    );
    request.setTimeout(opts.timeoutMs ?? DEFAULT_TIMEOUT_MS, () => {
      fail(new Error("timeout"));
      request.destroy();
    });
    request.on("error", (error) => fail(error));
    request.end();
  });
}

let activeFetches = 0;
const fetchWaiters: Array<() => void> = [];

async function withFetchSlot<T>(work: () => Promise<T>): Promise<T> {
  if (activeFetches >= MAX_CONCURRENT_FETCHES) {
    await new Promise<void>((resolve) => fetchWaiters.push(resolve));
  } else {
    activeFetches += 1;
  }
  try {
    return await work();
  } finally {
    const next = fetchWaiters.shift();
    if (next) next();
    else activeFetches -= 1;
  }
}

export async function fetchBadgePage(
  value: string,
  opts: FetchOptions = {},
): Promise<string> {
  const deadline =
    Date.now() + (opts.totalTimeoutMs ?? DEFAULT_TOTAL_TIMEOUT_MS);
  return withFetchSlot(() => fetchBadgePageWithin(value, opts, deadline));
}

async function fetchBadgePageWithin(
  value: string,
  opts: FetchOptions,
  deadline: number,
): Promise<string> {
  const maxRedirects = opts.maxRedirects ?? DEFAULT_MAX_REDIRECTS;
  async function follow(url: URL, redirect: number): Promise<string> {
    const response = await requestOnce(url, opts, deadline);
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      if (!response.location || redirect === maxRedirects) {
        throw new Error("redirect_limit");
      }
      return follow(new URL(response.location, url), redirect + 1);
    }
    if (response.status < 200 || response.status >= 300) {
      throw new Error("http_status");
    }
    if (!response.contentType.toLowerCase().includes("text/html")) {
      throw new Error("not_html");
    }
    return response.body;
  }
  return follow(new URL(value), 0);
}

export async function checkSubmissionBadge(
  database: DB,
  submissionId: string,
  opts: FetchOptions & { canonicalUrl?: string; now?: () => Date } = {},
): Promise<{ passed: boolean; status: "passed" | "missing" | "error" }> {
  const [submission] = await database
    .select()
    .from(submissions)
    .where(eq(submissions.id, submissionId))
    .limit(1);
  if (!submission || submission.listingKind !== "free_with_badge") {
    throw new Error("submission_not_found");
  }
  const now = opts.now?.() ?? new Date();
  const canonicalUrl = opts.canonicalUrl ?? process.env.NEXT_PUBLIC_APP_URL;
  if (!canonicalUrl) throw new Error("canonical_url_missing");
  let status: "passed" | "missing" | "error";
  let reason: string | null = null;
  try {
    const html = await fetchBadgePage(submission.normalizedUrl, opts);
    status = containsPrepkitBadge(html, canonicalUrl) ? "passed" : "missing";
    if (status === "missing") reason = "badge_missing";
  } catch (error) {
    status = "error";
    reason = badgeFailureReason(error);
  }
  const disappeared =
    submission.status === "approved" &&
    submission.badgeStatus === "passed" &&
    status !== "passed";
  // The badge is optional (prompt 41). A badge that was never verified is
  // not retried on a schedule; the submitter starts the next check.
  const everVerified = Boolean(submission.badgeVerifiedAt) || disappeared;
  await database.transaction(async (tx) => {
    await tx
      .update(submissions)
      .set({
        badgeStatus: status,
        badgeLastCheckedAt: now,
        badgeVerifiedAt:
          status === "passed" ? now : (submission.badgeVerifiedAt ?? null),
        badgeNextCheckAt:
          status === "passed"
            ? new Date(now.getTime() + BADGE_RECHECK_MS)
            : everVerified
              ? new Date(now.getTime() + BADGE_RETRY_MS)
              : null,
        badgeFailureReason: reason,
        badgeReviewRequired: submission.badgeReviewRequired || disappeared,
        updatedAt: now,
      })
      .where(eq(submissions.id, submission.id));
    await tx.insert(moderationEvents).values({
      submissionId: submission.id,
      actorKind: "system",
      action: disappeared ? "badge_disappeared" : "badge_checked",
      metadata: { status, reason },
    });
  });
  return { passed: status === "passed", status };
}

/** Bounds verifier failures before they enter the immutable audit evidence. */
export function badgeFailureReason(error: unknown): string {
  return error instanceof Error ? error.message.slice(0, 100) : "fetch_failed";
}

/** Worker entry point. Due rows are bounded and each result schedules itself. */
export async function runDueBadgeChecks(
  database: DB,
  opts: FetchOptions & {
    canonicalUrl?: string;
    now?: () => Date;
    limit?: number;
  } = {},
): Promise<Array<{ id: string; status: "passed" | "missing" | "error" }>> {
  const now = opts.now?.() ?? new Date();
  const due = await database
    .select({ id: submissions.id })
    .from(submissions)
    .where(
      and(
        eq(submissions.listingKind, "free_with_badge"),
        isNotNull(submissions.badgeNextCheckAt),
        lte(submissions.badgeNextCheckAt, now),
      ),
    )
    .orderBy(asc(submissions.badgeNextCheckAt), asc(submissions.id))
    .limit(Math.min(100, Math.max(1, opts.limit ?? 25)));
  const results: Array<{ id: string; status: "passed" | "missing" | "error" }> =
    [];
  for (const item of due) {
    const result = await checkSubmissionBadge(database, item.id, opts);
    results.push({ id: item.id, status: result.status });
  }
  return results;
}

/**
 * Prompt 41: the submitter's own "check my badge" action. Possession of the
 * private status token is the only authority; only an approved free listing
 * can be checked, and the same SSRF-limited fetch applies.
 */
export async function checkBadgeForStatusToken(
  database: DB,
  statusToken: string,
  opts: FetchOptions & { canonicalUrl?: string; now?: () => Date } = {},
): Promise<{
  status: "passed" | "missing" | "error";
  verifiedAt: Date | null;
}> {
  const [submission] = await database
    .select({
      id: submissions.id,
      status: submissions.status,
      listingKind: submissions.listingKind,
    })
    .from(submissions)
    .where(
      eq(
        submissions.statusTokenHash,
        createHash("sha256").update(statusToken).digest("hex"),
      ),
    )
    .limit(1);
  if (
    !submission ||
    submission.status !== "approved" ||
    submission.listingKind !== "free_with_badge"
  ) {
    throw new Error("submission_not_found");
  }
  const result = await checkSubmissionBadge(database, submission.id, opts);
  const [row] = await database
    .select({ verifiedAt: submissions.badgeVerifiedAt })
    .from(submissions)
    .where(eq(submissions.id, submission.id))
    .limit(1);
  return { status: result.status, verifiedAt: row?.verifiedAt ?? null };
}
