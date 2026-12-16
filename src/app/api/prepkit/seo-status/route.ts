import type { DirectoryFamily } from "@/lib/prepkit/directory-pages";
import { legalSlugs } from "@/lib/prepkit/legal";
import { CATEGORY_IDS, LISTING_TYPE_IDS } from "@/lib/prepkit/registries";
import { db } from "@/server/db/client";
import { listings, questions, slugRedirects } from "@/server/db/schema";
import {
  readDirectoryPage,
  readRoadmapFallback,
} from "@/server/prepkit/directory-pages";
import { and, eq } from "drizzle-orm";

export const dynamic = "force-dynamic";

/**
 * Prompt 64 P0-1: the middleware awaits this answer before every question
 * page, so existence is one indexed lookup. Reading the whole detail model
 * (related questions plus every directory page) took 0.5 to 2 seconds in
 * production and, under crawler load, ran past the middleware timeout.
 */
async function approvedQuestionExists(slug: string) {
  const [row] = await db
    .select({ id: questions.id })
    .from(questions)
    .where(and(eq(questions.slug, slug), eq(questions.status, "approved")))
    .limit(1);
  return !!row;
}
export async function GET(request: Request) {
  const url = new URL(request.url);
  const family = url.searchParams.get("family");
  const slug = url.searchParams.get("slug");
  const headers = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" };
  const registries: Record<string, string> = {
    listings: "listing",
    companies: "company",
    questions: "question",
    roadmaps: "roadmap",
    categories: "category",
    types: "listing_type",
    best: "directory_best",
    topics: "topic",
    languages: "programming_language",
    legal: "legal",
  };
  if (
    !family ||
    !Object.hasOwn(registries, family) ||
    !slug ||
    !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) ||
    slug.length > 80
  )
    return Response.json({ missing: true }, { headers });
  let current = slug;
  let resolved = false;
  const seen = new Set<string>();
  while (!seen.has(current) && seen.size < 20) {
    seen.add(current);
    const [redirect] = await db
      .select({ to: slugRedirects.toSlug })
      .from(slugRedirects)
      .where(
        and(
          eq(slugRedirects.registryType, registries[family] as string),
          eq(slugRedirects.fromSlug, current),
        ),
      )
      .limit(1);
    if (!redirect) {
      resolved = true;
      break;
    }
    current = redirect.to;
  }
  if (!resolved) return Response.json({ missing: true }, { headers });
  if (family === "listings") {
    const [listing] = await db
      .select({ status: listings.status })
      .from(listings)
      .where(eq(listings.slug, current))
      .limit(1);
    if (listing?.status === "retired")
      return Response.json({ gone: true }, { headers });
    if (listing?.status !== "approved")
      return Response.json({ missing: true }, { headers });
  }
  const directoryFamilies: Record<string, DirectoryFamily> = {
    best: "best",
    roadmaps: "role",
    topics: "topic",
    companies: "company",
    languages: "language",
  };
  const directoryFamily = directoryFamilies[family];
  const exists = directoryFamily
    ? !!(await readDirectoryPage(directoryFamily, current)) ||
      // Prompt 61: an approved roadmap without a role page keeps its URL.
      (directoryFamily === "role" && !!(await readRoadmapFallback(current)))
    : family === "questions"
      ? await approvedQuestionExists(current)
      : family === "categories"
        ? (CATEGORY_IDS as readonly string[]).includes(current)
        : family === "types"
          ? (LISTING_TYPE_IDS as readonly string[]).includes(current)
          : family === "legal"
            ? (legalSlugs as readonly string[]).includes(current)
            : true;
  if (!exists) return Response.json({ missing: true }, { headers });
  if (current !== slug && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(current))
    return Response.json({ slug: current }, { headers });
  return Response.json({}, { headers });
}
