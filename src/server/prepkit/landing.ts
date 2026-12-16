import "server-only";

import { and, asc, count, desc, eq, ne, sql } from "drizzle-orm";
import { unstable_cache } from "next/cache";
import { cache } from "react";

import type { Locale } from "@/lib/i18n/config";
import { isPolicyStale } from "@/lib/prepkit/companies";
import {
  DIRECTORY_FAMILIES,
  type DirectoryFamily,
} from "@/lib/prepkit/directory-pages";
import {
  type LandingCompanyPolicy,
  effectivePolicyStatus,
} from "@/lib/prepkit/landing";
import { db } from "@/server/db/client";
import { companies, interviewSessions, questions } from "@/server/db/schema";

import { DIRECTORY_CACHE_TAG, directoryIndex } from "./directory-pages";
import {
  type PublicListing,
  type SearchFacetRow,
  searchListings,
} from "./listing-search";
import { policyPublicationDate } from "./policy-publication-date";
import { readRoadmapIndex } from "./roadmap-pages";

/**
 * Landing page reads (prompt 46). Each reader is cached with the landing
 * tag and the directory tag, so an editorial publication that calls
 * `invalidateDirectoryPages()` refreshes the home page too. Every reader
 * returns plain serializable data; a section decides how to degrade when a
 * read fails, and nothing here substitutes a fallback catalogue.
 */
export const LANDING_CACHE_TAG = "prepkit:landing";
export const LANDING_REVALIDATE = 60;

const cacheOptions = {
  revalidate: LANDING_REVALIDATE,
  tags: [LANDING_CACHE_TAG, DIRECTORY_CACHE_TAG],
};

/** Approved company policy rows, most recently checked first. */
const cachedPolicies = unstable_cache(
  async (limit: number): Promise<LandingCompanyPolicy[]> => {
    const rows = await db
      .select({
        slug: companies.slug,
        name: companies.name,
        allowsAI: companies.allowsAI,
        verificationStatus: companies.verificationStatus,
        policySourceUrl: companies.policySourceUrl,
        sourcePublishedAt: companies.sourcePublishedAt,
        verifiedAt: companies.verifiedAt,
        policyStaleDays: companies.policyStaleDays,
      })
      .from(companies)
      .where(eq(companies.status, "approved"))
      // Verified rows first, then the most recently checked.
      .orderBy(
        asc(sql`${companies.verificationStatus} = 'unverified'`),
        desc(companies.verifiedAt),
        companies.name,
        companies.id,
      )
      .limit(limit);
    return rows.map((row) => {
      const stale =
        row.verificationStatus === "unverified" ||
        row.allowsAI === "unknown" ||
        isPolicyStale(row.verifiedAt, row.policyStaleDays);
      return {
        slug: row.slug,
        name: row.name,
        status: effectivePolicyStatus({
          allowsAI: row.allowsAI,
          verificationStatus: row.verificationStatus,
          stale,
        }),
        verification: row.verificationStatus,
        sourceUrl: row.policySourceUrl || null,
        sourceDate: policyPublicationDate(
          row.policySourceUrl || null,
          row.sourcePublishedAt
            ? new Date(row.sourcePublishedAt).toISOString()
            : null,
        ),
        lastChecked: row.verifiedAt
          ? new Date(row.verifiedAt).toISOString()
          : null,
        stale,
      };
    });
  },
  ["prepkit:landing:policies:v3"],
  cacheOptions,
);

export const landingCompanyPolicies = cache(
  (limit = 6): Promise<LandingCompanyPolicy[]> => cachedPolicies(limit),
);

/**
 * Approved listings in the directory's own order (featured promotions,
 * upvotes, recency). `searchListings` already serves from the listing
 * revision cache; this layer only adds the landing tag.
 */
const cachedListings = unstable_cache(
  async (limit: number): Promise<PublicListing[]> => {
    const result = await searchListings(db, { query: "", limit });
    return result.items;
  },
  ["prepkit:landing:listings:v1"],
  cacheOptions,
);

export const landingListings = cache(
  (limit = 6): Promise<PublicListing[]> => cachedListings(limit),
);

export type LandingDirectoryPage = {
  family: DirectoryFamily;
  slug: string;
  titles: Partial<Record<Locale, string>>;
};

/** Approved programmatic pages with their localized titles, all families. */
export const landingDirectoryPages = cache(
  async (): Promise<LandingDirectoryPage[]> => {
    const pages = await directoryIndex();
    return pages.map((page) => ({
      family: page.family as DirectoryFamily,
      slug: page.slug,
      titles: Object.fromEntries(
        Object.entries(page.editorial.copies).map(([locale, copy]) => [
          locale,
          copy.title,
        ]),
      ) as Partial<Record<Locale, string>>,
    }));
  },
);

/** A family hub that currently has published pages, and how many. */
export type PublishedGuideHub = { family: DirectoryFamily; pages: number };

/**
 * Hubs with at least one published page, in `DIRECTORY_FAMILIES` order.
 * The counts are the same ones each hub renders: `directoryIndex` for the
 * four programmatic families and the roadmap index for `/roadmaps`. An empty
 * hub is a `noindex` utility page, so the home page and header link only
 * the hubs returned here.
 */
const cachedGuideHubs = unstable_cache(
  async (): Promise<PublishedGuideHub[]> => {
    const [pages, roadmaps] = await Promise.all([
      directoryIndex(),
      readRoadmapIndex(),
    ]);
    return DIRECTORY_FAMILIES.map((family) => ({
      family,
      pages:
        family === "role"
          ? roadmaps.items.length
          : pages.filter((page) => page.family === family).length,
    })).filter((hub) => hub.pages > 0);
  },
  ["prepkit:landing:guide-hubs:v1"],
  cacheOptions,
);

export const publishedGuideHubs = cache(
  (): Promise<PublishedGuideHub[]> => cachedGuideHubs(),
);

export type LandingDirectorySnapshot = {
  items: PublicListing[];
  facets: SearchFacetRow[];
  total: number;
};

/**
 * One read of the approved directory for the home page: facet counts for
 * every browse tile and the total over the whole directory, plus the
 * "Free resources" cards. The cards are editorial picks (prompt 62 P1-25):
 * free listings only, the off-topic sources in
 * `EDITORIAL_PICK_EXCLUDED_SOURCES` left out, reviewed editorial first.
 * A tile, chip or card with a zero count is never rendered from this.
 */
const cachedSnapshot = unstable_cache(
  async (limit: number): Promise<LandingDirectorySnapshot> => {
    const [directory, picks] = await Promise.all([
      searchListings(db, { query: "", limit: 1 }),
      searchListings(db, { query: "", limit, picks: { freeOnly: true } }),
    ]);
    return {
      items: picks.items,
      facets: directory.facets,
      total: directory.total,
    };
  },
  ["prepkit:landing:snapshot:v2"],
  cacheOptions,
);

export const landingDirectorySnapshot = cache(
  (limit = 6): Promise<LandingDirectorySnapshot> => cachedSnapshot(limit),
);

export type LandingStats = {
  /** Approved company policies that are current and have a reviewed status. */
  checkedPolicies: number;
  /** Practice sessions members have run (aggregate only, no content). */
  practiceSessions: number;
  /** Approved interview questions. */
  questions: number;
  /** Attribution parties of approved listings, most-credited first. */
  sources: string[];
};

/** Real aggregates for the trust strip; each item hides at zero. */
const cachedStats = unstable_cache(
  async (): Promise<LandingStats> => {
    const [[policies], [sessions], sources, [questionRows]] = await Promise.all(
      [
        db
          .select({ value: count() })
          .from(companies)
          .where(
            and(
              eq(companies.status, "approved"),
              ne(companies.verificationStatus, "unverified"),
              ne(companies.allowsAI, "unknown"),
              sql`now() < ${companies.verifiedAt} + ${companies.policyStaleDays} * interval '1 day'`,
            ),
          ),
        db.select({ value: count() }).from(interviewSessions),
        db.execute<{ party: string }>(
          sql`select attribution->>'party' as party from prepkit_listings where status = 'approved' and attribution->>'party' is not null group by 1 order by count(*) desc, 1 limit 6`,
        ),
        db
          .select({ value: count() })
          .from(questions)
          .where(eq(questions.status, "approved")),
      ],
    );
    return {
      checkedPolicies: policies?.value ?? 0,
      practiceSessions: sessions?.value ?? 0,
      questions: questionRows?.value ?? 0,
      sources: Array.from(sources, (row) => row.party).filter(Boolean),
    };
  },
  ["prepkit:landing:stats:v2"],
  cacheOptions,
);

export const landingStats = cache((): Promise<LandingStats> => cachedStats());
