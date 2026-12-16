import { isFeatureOn } from "@/lib/prepkit/features";
import { FLASHCARDS_PATH } from "@/lib/prepkit/flashcards";
import {
  GUIDE_INDEX_PATH,
  guideTopicPath,
  guideTopicsFor,
} from "@/lib/prepkit/guide/topics";
import { PATH_PICKER_PATH } from "@/lib/prepkit/path-picker";
import { recentCompanyChanges } from "@/server/prepkit/company-changes";
import { hasApprovedScenario } from "@/server/prepkit/scenarios";
import "server-only";

import {
  DIRECTORY_FAMILIES,
  directoryHubPath,
  directoryPath,
} from "@/lib/prepkit/directory-pages";
import {
  legalContentUpdatedAt,
  legalPath,
  legalSlugs,
} from "@/lib/prepkit/legal";
import {
  ORIGINAL_QUESTION_INDEX_PATH,
  originalQuestionPath,
} from "@/lib/prepkit/original-question-index";
import {
  type SeoFamily,
  isReferenceOnlyListing,
  isThinMetadataListing,
} from "@/lib/prepkit/seo";
import { db } from "@/server/db/client";
import { listings } from "@/server/db/schema";
import { asc, eq, sql } from "drizzle-orm";
import { cache } from "react";
import {
  approvedCompanyFacts,
  questionCatalogFacets,
} from "./company-questions";
import { directoryIndex } from "./directory-pages";
import { readOriginalQuestionDiscovery } from "./original-questions";
import { readRoadmapIndex } from "./roadmap-pages";

export type SeoEntry = {
  path: string;
  family: SeoFamily;
  updatedAt?: string;
  titles?: Partial<Record<string, string>>;
};

// Use the owning publication and licensing boundaries. No pending resource,
// reference-only question, member object or private submission enters discovery.
export const seoListings = cache(async () => {
  const rows = await db
    .select({
      slug: listings.slug,
      title: listings.title,
      url: listings.url,
      sourceRepo: listings.sourceRepo,
      createdAt: listings.createdAt,
      // Keep the outer qualifier: Drizzle strips Column qualifiers in scalar selections.
      publishedAt: sql<
        string | null
      >`(select min(e.created_at) from prepkit_listing_audit_events e where e.listing_id="prepkit_listings"."id" and e.to_status='approved' and e.from_status is distinct from 'approved')`,
      updatedAt: listings.updatedAt,
    })
    .from(listings)
    .where(eq(listings.status, "approved"))
    .orderBy(asc(listings.slug));
  // Content-depth 2026-12-10: thin metadata-only pages are `noindex, follow`
  // and stay out of the sitemap, IndexNow (sitemap-derived) and the feed.
  return rows.filter(
    (row) => !isReferenceOnlyListing(row) && !isThinMetadataListing(row),
  );
});

/**
 * Content-depth program (2026-12-09): PrepKit original practice questions,
 * approved only. The index joins discovery while at least one question is
 * approved. Each question's lastmod is its review time or its last
 * publication change, whichever is later. Kept separate from `seoListings`.
 */
export const seoOriginalQuestions = cache(async (): Promise<SeoEntry[]> => {
  const rows = await readOriginalQuestionDiscovery();
  if (!rows.length) return [];
  const questions = rows.map(
    (row): SeoEntry => ({
      path: originalQuestionPath(row.slug),
      family: "questions",
      updatedAt:
        row.updatedAt > row.reviewedAt ? row.updatedAt : row.reviewedAt,
      titles: row.titles,
    }),
  );
  return [
    {
      path: ORIGINAL_QUESTION_INDEX_PATH,
      family: "pages",
      updatedAt: questions
        .map((entry) => entry.updatedAt as string)
        .reduce((a, b) => (a > b ? a : b)),
    },
    // Prompt 68: the flashcards bare page, while approved questions exist.
    {
      path: FLASHCARDS_PATH,
      family: "questions",
      updatedAt: questions
        .map((entry) => entry.updatedAt as string)
        .reduce((a, b) => (a > b ? a : b)),
    },
    ...questions,
  ];
});

export const seoEntries = cache(async (): Promise<SeoEntry[]> => {
  const [pages, resources, roadmapIndex, questionIndex] = await Promise.all([
    directoryIndex(),
    seoListings(),
    readRoadmapIndex(),
    questionCatalogFacets(db),
  ]);
  // Prompt 61 P2.3: the unfiltered question index is listed only while it
  // has approved questions. Filtered variants and question detail pages
  // (`noindex, follow`) are never listed.
  const questionEntries: SeoEntry[] = questionIndex.total
    ? [
        {
          path: "/questions",
          family: "pages",
          ...(questionIndex.updatedAt
            ? { updatedAt: questionIndex.updatedAt }
            : {}),
        },
      ]
    : [];
  // Prompt 61: the roadmap index joins discovery only when at least one
  // roadmap has a public URL. Roadmaps embedded by a role page are found
  // through that page; a roadmap on its own URL is listed only when it
  // passes the fallback thin-page check.
  const linkable = roadmapIndex.items;
  const roadmapEntries: SeoEntry[] = linkable.length
    ? [
        {
          path: "/roadmaps",
          family: "pages",
          updatedAt: linkable
            .map((item) => item.updatedAt)
            .reduce((a, b) => (a > b ? a : b)),
        },
        // Prompt 68: the path picker's bare page, in every locale.
        {
          path: PATH_PICKER_PATH,
          family: "roadmaps",
          updatedAt: linkable
            .map((item) => item.updatedAt)
            .reduce((a, b) => (a > b ? a : b)),
        },
        ...linkable
          .filter((item) => item.linkKind === "roadmap" && item.indexable)
          .map(
            (item): SeoEntry => ({
              path: item.href,
              family: "roadmaps",
              updatedAt: item.updatedAt,
              titles: { en: item.title },
            }),
          ),
      ]
    : [];
  // 3x prompt 14: a family hub joins discovery only while it lists at least
  // one approved, guard-passing page. Role pages use the roadmap index above.
  const hubEntries = DIRECTORY_FAMILIES.filter(
    (family) => family !== "role",
  ).flatMap((family): SeoEntry[] => {
    const members = pages.filter((page) => page.family === family);
    if (!members.length) return [];
    return [
      {
        path: directoryHubPath(family),
        family: "pages",
        updatedAt: members
          .map((page) => page.updatedAt)
          .reduce((a, b) => (a > b ? a : b)),
      },
    ];
  });
  // Prompt 61 P4.2: the company AI-policy index while companies exist.
  const companyFacts = await approvedCompanyFacts(db);
  const policyEntries: SeoEntry[] = companyFacts.total
    ? [
        {
          path: "/companies/ai-policies",
          family: "pages",
          ...(companyFacts.updatedAt
            ? { updatedAt: companyFacts.updatedAt }
            : {}),
        },
      ]
    : [];
  // Prompt 67 C.5: the recent-changes page joins discovery only once it has
  // published entries, and only while change alerts are on.
  const latestChange = isFeatureOn("changeAlerts")
    ? (await recentCompanyChanges(db, 1).catch(() => []))[0]
    : undefined;
  // Prompt 67 R.10: the round library once an approved scenario exists.
  if (
    isFeatureOn("aiRounds") &&
    (await hasApprovedScenario(db).catch(() => false))
  )
    policyEntries.push({ path: "/ai-rounds", family: "pages" });
  if (latestChange)
    policyEntries.push({
      path: "/companies/ai-policies/changes",
      family: "pages",
      updatedAt: latestChange.publishedAt,
    });
  return [
    ...roadmapEntries,
    ...questionEntries,
    ...(await seoOriginalQuestions()),
    ...policyEntries,
    ...hubEntries,
    ...["", "/browse", "/faq", "/submit", "/newsletter", "/sitemap"].map(
      (path): SeoEntry => ({ path, family: "pages" }),
    ),
    // Prompt 71 P7.5: the help index and each topic of this deployment.
    { path: GUIDE_INDEX_PATH, family: "pages" } satisfies SeoEntry,
    ...guideTopicsFor({ targetedPrep: isFeatureOn("targetedPrep") }).map(
      (topic): SeoEntry => ({
        path: guideTopicPath(topic.id),
        family: "pages",
        updatedAt: topic.updatedOn,
      }),
    ),
    ...["/legal", ...legalSlugs.map(legalPath)].map(
      (path): SeoEntry => ({
        path,
        family: "legal",
        updatedAt: legalContentUpdatedAt(path.slice(7)),
      }),
    ),
    ...pages.map(
      (page): SeoEntry => ({
        path: directoryPath(page.family, page.slug),
        family:
          page.family === "company"
            ? "companies"
            : page.family === "role"
              ? "roadmaps"
              : "programmatic",
        updatedAt: page.updatedAt,
        titles: Object.fromEntries(
          Object.entries(page.editorial.copies).map(([locale, copy]) => [
            locale,
            copy?.title,
          ]),
        ),
      }),
    ),
    ...resources.map(
      (listing): SeoEntry => ({
        path: `/listings/${listing.slug}`,
        family: "listings",
        updatedAt: listing.updatedAt.toISOString(),
        titles: { en: listing.title },
      }),
    ),
  ].sort((a, b) => a.path.localeCompare(b.path));
});
