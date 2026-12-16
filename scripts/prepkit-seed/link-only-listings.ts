import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { eq, inArray } from "drizzle-orm";
import { z } from "zod";

import { type ListingData, listingData } from "../../src/lib/prepkit/listings";
import {
  LISTING_TYPE_IDS,
  ROLE_IDS,
  SOURCE_REPOSITORY_REGISTRY,
  TOPIC_IDS,
} from "../../src/lib/prepkit/registries";
import { isReferenceOnlyListing } from "../../src/lib/prepkit/seo";
import type { DB } from "../../src/server/db/client";
import * as schema from "../../src/server/db/schema";
import { writeListing } from "../../src/server/prepkit/listings";

/**
 * Prompt 65 L.4: reviewed link-only reading-list entries. Each entry is a
 * reviewer-written title, the canonical URL and a PrepKit-written
 * description of what kind of document it is. Nothing is fetched here and
 * no text from the linked page is stored. Every entry must name a
 * registered `LINK_ONLY` source, so the listing writer, the database guard
 * and `isReferenceOnlyListing` treat it as reference-only: it never enters
 * the derived-content pipeline, the sitemap or IndexNow.
 */
export const LINK_ONLY_LISTINGS_FILE =
  "data/prepkit-seed/fde-link-only-listings.json";
const DASH = /[–—―]/;
const REASON = "Prompt 65 L.4 reviewed link-only reading list.";
const sha256 = (value: string) =>
  createHash("sha256").update(value).digest("hex");

const entry = z
  .object({
    slug: z.string().min(1).max(80),
    evidenceRef: z.string().regex(/^S-\d{2}$/),
    title: z.string().trim().min(1).max(200),
    url: z.string().url().startsWith("https://"),
    publisher: z.string().trim().min(1).max(200),
    sourceRepo: z.string().min(1),
    type: z.enum(LISTING_TYPE_IDS),
    roles: z.array(z.enum(ROLE_IDS)).max(30),
    tags: z.array(z.enum(TOPIC_IDS)).max(30),
    description: z.string().trim().min(60).max(500),
  })
  .strict();
export const linkOnlyListingsFile = z
  .object({
    version: z.literal(1),
    reviewedAt: z.string().datetime(),
    reviewedBy: z.string().min(1),
    evidence: z.string().min(1),
    headCheckedAt: z.string().datetime(),
    entries: z.array(entry).min(1).max(100),
  })
  .strict();
export type LinkOnlyListingsFile = z.infer<typeof linkOnlyListingsFile>;

/**
 * True when `url` sits on the registered source: the same origin with no
 * explicit port, and the source path or a path below it. A raw string
 * prefix would also accept `https://a16z.com.example` or another tenant on
 * the same job board (`/palantirfake`).
 */
export function withinSource(url: string, sourceUrl: string): boolean {
  let target: URL;
  let base: URL;
  try {
    target = new URL(url);
    base = new URL(sourceUrl);
  } catch {
    return false;
  }
  if (target.origin !== base.origin || target.port !== "") return false;
  if (target.username || target.password) return false;
  const root = base.pathname.replace(/\/+$/, "");
  return (
    root === "" ||
    target.pathname === root ||
    target.pathname.startsWith(`${root}/`)
  );
}

/** Validates the file and builds the listing writer input for each entry. */
export function linkOnlyListingPlan(raw: unknown): {
  issues: string[];
  listings: ListingData[];
} {
  const file = linkOnlyListingsFile.parse(raw);
  const issues: string[] = [];
  const listings: ListingData[] = [];
  const seen = new Set<string>();
  for (const item of file.entries) {
    const source = SOURCE_REPOSITORY_REGISTRY.find(
      (row) => row.id === item.sourceRepo,
    );
    if (source?.classification !== "LINK_ONLY")
      issues.push(`source-not-link-only:${item.slug}`);
    else if (!withinSource(item.url, source.repositoryUrl))
      issues.push(`url-outside-source:${item.slug}`);
    for (const key of ["slug", "url", "title"] as const) {
      if (seen.has(`${key}:${item[key]}`))
        issues.push(`duplicate-${key}:${item.slug}`);
      seen.add(`${key}:${item[key]}`);
    }
    if (DASH.test(item.title) || DASH.test(item.description))
      issues.push(`dash:${item.slug}`);
    const parsed = listingData.safeParse({
      slug: item.slug,
      title: item.title,
      description: item.description,
      publisher: item.publisher,
      url: item.url,
      type: item.type,
      difficulty: "unknown",
      priceModel: "free",
      priceMinor: null,
      currency: null,
      featured: false,
      sponsored: false,
      disclosure: null,
      promotionEndsAt: null,
      sourceRepo: item.sourceRepo,
      sourceCommit: null,
      license: source?.licenseId ?? "non-redistributable",
      lastSynced: file.headCheckedAt,
      contentMode: "original",
      attribution: {
        sourceUrl: item.url,
        party: item.publisher,
        notice: "",
        licenseSnapshotHash: null,
        acquisitionMethod: "manual",
        contentHash: null,
        modificationNote:
          "Reviewer-written title and PrepKit-written description. No text from the linked page is stored.",
        section: "directory",
      },
      categories: [],
      tags: item.tags,
      roles: item.roles,
      languages: [],
    });
    if (!parsed.success) {
      issues.push(`invalid-listing:${item.slug}`);
      continue;
    }
    if (!isReferenceOnlyListing(parsed.data))
      issues.push(`not-reference-only:${item.slug}`);
    listings.push(parsed.data);
  }
  return { issues, listings };
}

export type LinkOnlyListingOutcome = {
  slug: string;
  outcome: "created" | "updated" | "unchanged";
};

class DryRun extends Error {}

/**
 * Creates or updates each entry through the audited listing writer, as an
 * admin actor, in one transaction. A slug already used by a listing from a
 * different source or URL is refused rather than taken over. `dryRun` rolls
 * back after the report. A second run reports every entry unchanged.
 */
export async function applyLinkOnlyListings(
  db: DB,
  actorId: string,
  raw: unknown,
  options: { dryRun?: boolean } = {},
) {
  z.string().uuid().parse(actorId);
  const plan = linkOnlyListingPlan(raw);
  if (plan.issues.length)
    throw new Error(`link-only-listings-invalid\n${plan.issues.join("\n")}`);
  const outcomes: LinkOnlyListingOutcome[] = [];
  try {
    await db.transaction(async (tx) => {
      const slugs = plan.listings.map((listing) => listing.slug);
      const urls = plan.listings.map((listing) => listing.url);
      const existing = await tx
        .select()
        .from(schema.listings)
        .where(inArray(schema.listings.slug, slugs));
      const byUrl = await tx
        .select({ slug: schema.listings.slug, url: schema.listings.url })
        .from(schema.listings)
        .where(inArray(schema.listings.url, urls));
      for (const data of plan.listings) {
        const current = existing.find((row) => row.slug === data.slug);
        if (byUrl.some((row) => row.url === data.url && row.slug !== data.slug))
          throw new Error(`link-only-listings-url-taken\n${data.slug}`);
        if (
          current &&
          (current.sourceRepo !== data.sourceRepo || current.url !== data.url)
        )
          throw new Error(`link-only-listings-slug-taken\n${data.slug}`);
        if (current && current.status === "approved") {
          const [roles, tags] = await Promise.all([
            tx
              .select({ id: schema.listingRoles.roleId })
              .from(schema.listingRoles)
              .where(eq(schema.listingRoles.listingId, current.id)),
            tx
              .select({ id: schema.listingTags.topicId })
              .from(schema.listingTags)
              .where(eq(schema.listingTags.listingId, current.id)),
          ]);
          const same =
            current.title === data.title &&
            current.description === data.description &&
            current.publisher === data.publisher &&
            current.type === data.type &&
            current.license === data.license &&
            current.contentMode === data.contentMode &&
            current.lastSynced?.toISOString() ===
              new Date(data.lastSynced ?? 0).toISOString() &&
            isDeepStrictEqual(current.attribution, data.attribution) &&
            isDeepStrictEqual(roles.map((row) => row.id).sort(), data.roles) &&
            isDeepStrictEqual(tags.map((row) => row.id).sort(), data.tags);
          if (same) {
            outcomes.push({ slug: data.slug, outcome: "unchanged" });
            continue;
          }
        }
        const idempotencyKey = `link-only:${sha256(
          `${data.slug}:${JSON.stringify(data)}:${current?.version ?? 0}`,
        )}`;
        const written = await writeListing(tx as unknown as DB, {
          actorId,
          idempotencyKey,
          reason: REASON,
          action: current ? "update" : "create",
          ...(current ? { id: current.id, version: current.version } : {}),
          status: "approved",
          data,
        });
        if (!current)
          await writeListing(tx as unknown as DB, {
            actorId,
            idempotencyKey: `${idempotencyKey}:approve`,
            reason: REASON,
            action: "update",
            id: written.id,
            version: written.version,
            status: "approved",
            data,
          });
        outcomes.push({
          slug: data.slug,
          outcome: current ? "updated" : "created",
        });
      }
      if (options.dryRun) throw new DryRun();
    });
  } catch (error) {
    if (!(error instanceof DryRun)) throw error;
  }
  return { dryRun: options.dryRun === true, listings: outcomes };
}
