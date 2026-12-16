import "server-only";

import { notFound } from "next/navigation";
import { cache } from "react";

import { directoryPath } from "@/lib/prepkit/directory-pages";
import { isStaticFamilyChild } from "@/lib/prepkit/navigation";
import {
  type QuestionMode,
  questionModeForTopic,
} from "@/lib/prepkit/question-modes";
import { db } from "@/server/db/client";
import {
  EditorialError,
  questionBySlug,
  questionIndex,
} from "./company-questions";
import { directoryIndex } from "./directory-pages";
import { listingBySlug, searchListings } from "./listing-search";
import { ListingError } from "./listings";

/**
 * Read models for the listing and question detail routes (prompt 33).
 * Only approved records are returned; an unpublished slug is `null` so the
 * route answers 404. Related items and programmatic parents come from the
 * same approved readers the directory pages use.
 */
export type DetailParent = {
  path: string;
  titles: Partial<Record<string, string>>;
};

async function parentsFor(
  match: (page: Awaited<ReturnType<typeof directoryIndex>>[number]) => boolean,
): Promise<DetailParent[]> {
  return (await directoryIndex()).filter(match).map((page) => ({
    path: directoryPath(page.family, page.slug),
    titles: Object.fromEntries(
      Object.entries(page.editorial.copies).map(([locale, copy]) => [
        locale,
        copy?.title,
      ]),
    ),
  }));
}

export const readListingDetail = cache(async (slug: string) => {
  let listing: Awaited<ReturnType<typeof listingBySlug>>;
  try {
    listing = await listingBySlug(db, slug);
  } catch (error) {
    if (error instanceof ListingError && error.code === "NOT_FOUND")
      return null;
    throw error;
  }
  // Prompt 61 P3.12 "Practice this topic": the first listing topic with a
  // practice mode, and an approved question on that topic when one exists.
  const topicId = (listing.tags ?? []).find((tag) => questionModeForTopic(tag));
  const mode = topicId ? questionModeForTopic(topicId) : null;
  const [related, parents, topicQuestions] = await Promise.all([
    // Prompt 62 P1-25: related picks share a category, skip off-topic
    // sources and rank by shared topics, then reviewed editorial.
    searchListings(
      db,
      { query: "", limit: 6, picks: { freeOnly: false } },
      listing.id,
    ),
    parentsFor((page) => page.listings.some((item) => item.slug === slug)),
    topicId ? questionIndex(db, { topicId, limit: 1 }) : Promise.resolve([]),
  ]);
  const practice: {
    mode: QuestionMode;
    topicId: string;
    questionSlug: string | null;
  } | null =
    mode && topicId
      ? { mode, topicId, questionSlug: topicQuestions[0]?.slug ?? null }
      : null;
  return { listing, related: related.items, parents, practice };
});

export type ListingDetailData = NonNullable<
  Awaited<ReturnType<typeof readListingDetail>>
>;

export const readQuestionDetail = cache(async (slug: string) => {
  let question: Awaited<ReturnType<typeof questionBySlug>>;
  try {
    question = await questionBySlug(db, slug);
  } catch (error) {
    if (error instanceof EditorialError && error.code === "NOT_FOUND")
      return null;
    throw error;
  }
  const [sameTopic, parents] = await Promise.all([
    questionIndex(db, { topicId: question.topicId, limit: 7 }),
    parentsFor((page) => page.questions.some((item) => item.slug === slug)),
  ]);
  return {
    question,
    related: sameTopic.filter((item) => item.id !== question.id).slice(0, 6),
    parents,
  };
});

export type QuestionDetailData = NonNullable<
  Awaited<ReturnType<typeof readQuestionDetail>>
>;

/** Runs in the public layout, above the loading boundary, for a real 404. */
export async function guardDetailRequest(path: string | null) {
  if (!path) return;
  const match =
    /^\/(?:en|es|fr|de|ar|ru|zh|ja)\/(listings|questions)\/([^/?]+)\/?(?:\?.*)?$/.exec(
      path,
    );
  // A static child (the practice question index) is its own page.
  if (!match || isStaticFamilyChild(match[1] as string, match[2] as string))
    return;
  let slug: string;
  try {
    slug = decodeURIComponent(match[2] as string);
  } catch {
    notFound();
  }
  const found =
    match[1] === "listings"
      ? await readListingDetail(slug)
      : await readQuestionDetail(slug);
  if (!found) notFound();
}
