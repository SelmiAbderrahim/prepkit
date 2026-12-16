import "server-only";

import { and, eq, sql } from "drizzle-orm";
import { revalidateTag, unstable_cache } from "next/cache";
import { notFound } from "next/navigation";
import { cache } from "react";

import {
  DIRECTORY_FAMILIES,
  DIRECTORY_PREFIXES,
  type DirectoryFamily,
  countedOriginalQuestions,
  directoryEditorial,
  directoryGuardFailures,
  directoryPageFacet,
} from "@/lib/prepkit/directory-pages";
import { isPermanentlyLinkOnly } from "@/lib/prepkit/ingestion";
import { isStaticFamilyChild } from "@/lib/prepkit/navigation";
import { db } from "@/server/db/client";
import { directoryPages } from "@/server/db/schema";
import {
  EditorialError,
  companyBySlug,
  questionBySlug,
} from "./company-questions";
import { listingBySlug } from "./listing-search";
import { ListingError } from "./listings";
import { originalQuestionsBySlugs } from "./original-questions";
import {
  type PublicRoadmapNode,
  RoadmapError,
  roadmapBySlug,
} from "./roadmaps";

export const DIRECTORY_CACHE_TAG = "prepkit:directory";
export const DIRECTORY_REVALIDATE = 60;

async function approved<T>(action: () => Promise<T>): Promise<T | null> {
  try {
    return await action();
  } catch (error) {
    if (
      (error instanceof ListingError ||
        error instanceof EditorialError ||
        error instanceof RoadmapError) &&
      error.code === "NOT_FOUND"
    )
      return null;
    throw error;
  }
}
function nodeCount(node: PublicRoadmapNode): number {
  return 1 + node.children.reduce((sum, child) => sum + nodeCount(child), 0);
}

/** All consumers use the same guard, including discovery. No fallback catalogue
 * is published when the database is unavailable. */
async function loadPage(family: DirectoryFamily, slug: string) {
  const [record] = await db
    .select()
    .from(directoryPages)
    .where(
      and(
        eq(directoryPages.family, family),
        eq(directoryPages.slug, slug),
        eq(directoryPages.status, "approved"),
      ),
    )
    .limit(1);
  if (!record) return null;
  const parsed = directoryEditorial.safeParse(record.editorial);
  if (!parsed.success) return null;
  const editorial = parsed.data;
  if (Date.parse(editorial.reviewedAt) > Date.now()) return null;
  // Duplicated lead copy cannot manufacture a second indexable intent.
  // Compare in SQL: selecting every approved page's editorial here moved
  // megabytes of JSON per page load and saturated Postgres.
  const answer = editorial.copies.en?.answer ?? null;
  const [duplicates] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(directoryPages)
    .where(
      and(
        eq(directoryPages.status, "approved"),
        answer === null
          ? sql`${directoryPages.editorial}->'copies'->'en'->'answer' is null`
          : sql`${directoryPages.editorial}->'copies'->'en'->>'answer' = ${answer}`,
      ),
    );
  if (duplicates?.count !== 1) return null;
  const listings = (
    await Promise.all(
      [...new Set(editorial.listingSlugs)].map((value) =>
        approved(() => listingBySlug(db, value)),
      ),
    )
  ).filter((value) => value !== null);
  const questions = (
    await Promise.all(
      [...new Set(editorial.questionSlugs)].map((value) =>
        approved(() => questionBySlug(db, value)),
      ),
    )
  ).filter((value) => value !== null);
  const roadmap = editorial.roadmapSlug
    ? await approved(() => roadmapBySlug(db, editorial.roadmapSlug as string))
    : null;
  const company = editorial.companySlug
    ? await approved(() => companyBySlug(db, editorial.companySlug as string))
    : null;
  // 2026-12-09 operator decision (see `countedOriginalQuestions`): approved
  // PrepKit originals the page selects count on topic and language pages
  // when they match the page facet. Company pages never read them.
  const facet = directoryPageFacet(family, slug);
  const originals =
    family === "topic" || family === "language"
      ? countedOriginalQuestions(
          family,
          facet,
          await originalQuestionsBySlugs(
            db,
            editorial.originalQuestionSlugs ?? [],
          ),
        )
      : [];
  if (
    directoryGuardFailures(family, {
      listings: listings.map((item) => ({
        type: item.type,
        // Publisher of the linked work when recorded; else the attribution party.
        party: item.publisher ?? item.attribution.party,
      })),
      questionSlugs: questions.map((question) => question.slug),
      originalQuestions: originals,
      facet,
      roadmapNodes: roadmap ? nodeCount(roadmap.root) : null,
      company: company
        ? {
            processes: company.interviewProcess.length,
            relatedQuestionSlugs: company.relatedQuestions.map(
              (related) => related.slug,
            ),
          }
        : null,
    }).length
  )
    return null;
  // Restricted question sources remain title/URL references regardless of body.
  const references = questions.map((question) => ({
    ...question,
    body: null,
    lastSynced: question.lastSynced?.toISOString() ?? null,
    createdAt: question.createdAt.toISOString(),
    updatedAt: question.updatedAt.toISOString(),
  }));
  if (roadmap && isPermanentlyLinkOnly({ sourceId: roadmap.sourceRepo }))
    return null;
  return {
    family,
    slug,
    editorial,
    listings,
    questions: references,
    originalQuestions: originals,
    roadmap: roadmap
      ? {
          ...roadmap,
          lastSynced: roadmap.lastSynced
            ? roadmap.lastSynced.toISOString()
            : null,
          createdAt: roadmap.createdAt.toISOString(),
          updatedAt: roadmap.updatedAt.toISOString(),
        }
      : null,
    company: company
      ? {
          ...company,
          sourcePublishedAt: company.sourcePublishedAt.toISOString(),
          verifiedAt: company.verifiedAt.toISOString(),
          createdAt: company.createdAt.toISOString(),
          updatedAt: company.updatedAt.toISOString(),
        }
      : null,
    // A selected resource edit changes the rendered page even when its
    // original editorial copy has not changed.
    updatedAt: new Date(
      Math.max(
        record.updatedAt.getTime(),
        ...listings.map((item) => Date.parse(item.updatedAt)),
        ...questions.map((item) => item.updatedAt.getTime()),
        ...originals.map((item) => Date.parse(item.updatedAt)),
        roadmap?.updatedAt.getTime() ?? 0,
        company?.updatedAt.getTime() ?? 0,
      ),
    ).toISOString(),
  };
}

export type DirectoryPageData = NonNullable<
  Awaited<ReturnType<typeof loadPage>>
>;
const cachedPage = unstable_cache(
  async (family: DirectoryFamily, slug: string, _revision: string) =>
    loadPage(family, slug),
  ["prepkit:directory:page:v2"],
  {
    revalidate: DIRECTORY_REVALIDATE,
    tags: [DIRECTORY_CACHE_TAG],
  },
);
// React memoization lasts for one server render, so discovery and metadata
// share this fingerprint without caching publication changes across requests.
const directoryRevision = cache(async () => {
  const [revision] = await db.execute<{
    value: string;
  }>(sql`select concat_ws(':',
    (select revision from prepkit_listing_revision where id=1),
    (select md5(coalesce(string_agg(id::text || status || version::text, ',' order by id), '')) from prepkit_questions),
    (select md5(coalesce(string_agg(id::text || status || version::text, ',' order by id), '')) from prepkit_companies),
    (select md5(coalesce(string_agg(id::text || status || version::text, ',' order by id), '')) from prepkit_original_questions),
    (select md5(coalesce(string_agg(id::text || status || updated_at::text, ',' order by id), '')) from prepkit_roadmaps),
    (select md5(coalesce(string_agg(id::text || status || editorial::text, ',' order by id), '')) from prepkit_directory_pages)
  ) as value`);
  if (!revision) throw new Error("Missing directory revision");
  return revision.value;
});
export const readDirectoryPage = cache(
  async (family: DirectoryFamily, slug: string) => {
    // Publication changes get a different cache key even when an external CLI
    // cannot call the Next request-context invalidation API.
    return cachedPage(family, slug, await directoryRevision());
  },
);

/**
 * Prompt 61: an approved roadmap that no qualified role page embeds keeps
 * its own URL, `/roadmaps/<roadmap slug>`, on the role detail route. Same
 * publication guards as an embedded roadmap: approved only, never a
 * permanently link-only source, cached under the directory revision.
 */
async function loadRoadmapFallback(slug: string) {
  const roadmap = await approved(() => roadmapBySlug(db, slug));
  if (!roadmap || isPermanentlyLinkOnly({ sourceId: roadmap.sourceRepo }))
    return null;
  return {
    ...roadmap,
    lastSynced: roadmap.lastSynced ? roadmap.lastSynced.toISOString() : null,
    createdAt: roadmap.createdAt.toISOString(),
    updatedAt: roadmap.updatedAt.toISOString(),
  };
}
export type RoadmapFallbackData = NonNullable<
  Awaited<ReturnType<typeof loadRoadmapFallback>>
>;
const cachedRoadmapFallback = unstable_cache(
  async (slug: string, _revision: string) => loadRoadmapFallback(slug),
  ["prepkit:directory:roadmap:v1"],
  { revalidate: DIRECTORY_REVALIDATE, tags: [DIRECTORY_CACHE_TAG] },
);
export const readRoadmapFallback = cache(async (slug: string) =>
  cachedRoadmapFallback(slug, await directoryRevision()),
);

/** Call from a Next mutation after an editorial transaction commits. */
export function invalidateDirectoryPages() {
  revalidateTag(DIRECTORY_CACHE_TAG);
}
export const directoryIndex = cache(async () => {
  const rows = await db
    .select({ family: directoryPages.family, slug: directoryPages.slug })
    .from(directoryPages)
    .where(eq(directoryPages.status, "approved"));
  const pages: DirectoryPageData[] = [];
  if (rows.length === 0) return pages;
  // Route handlers do not have React's render memoization context. Pass the
  // one fingerprint explicitly so their index also reads it only once.
  const revision = await directoryRevision();
  // Bound concurrent cold-cache readers while preserving database row order.
  for (let offset = 0; offset < rows.length; offset += 8) {
    const batch = await Promise.all(
      rows
        .slice(offset, offset + 8)
        .map((row) =>
          DIRECTORY_FAMILIES.includes(row.family as DirectoryFamily)
            ? cachedPage(row.family as DirectoryFamily, row.slug, revision)
            : null,
        ),
    );
    for (const page of batch) if (page) pages.push(page);
  }
  return pages;
});

/** Runs above the locale loading boundary to preserve actual 404 status. */
export async function guardDirectoryRequest(path: string | null) {
  if (!path) return;
  const match =
    /^\/(?:en|es|fr|de|ar|ru|zh|ja)\/(best|roadmaps|topics|companies|languages)\/([^/?]+)\/?(?:\?.*)?$/.exec(
      path,
    );
  if (!match || isStaticFamilyChild(match[1] as string, match[2] as string))
    return;
  const family = DIRECTORY_FAMILIES.find(
    (value) => DIRECTORY_PREFIXES[value] === match[1],
  ) as DirectoryFamily;
  let slug: string;
  try {
    slug = decodeURIComponent(match[2] as string);
  } catch {
    notFound();
  }
  if (await readDirectoryPage(family, slug)) return;
  if (family === "role" && (await readRoadmapFallback(slug))) return;
  notFound();
}
