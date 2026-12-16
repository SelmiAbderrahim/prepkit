import { z } from "zod";

import { PROGRAMMING_LANGUAGE_IDS, TOPIC_IDS } from "@/lib/prepkit/registries";
import { locales } from "@/lib/seo/site";

export const DIRECTORY_FAMILIES = [
  "best",
  "role",
  "topic",
  "company",
  "language",
] as const;
export type DirectoryFamily = (typeof DIRECTORY_FAMILIES)[number];
export const DIRECTORY_PREFIXES: Record<DirectoryFamily, string> = {
  best: "best",
  role: "roadmaps",
  topic: "topics",
  company: "companies",
  language: "languages",
};
/**
 * Thin-page guard thresholds. The runtime reader in
 * `src/server/prepkit/directory-pages.ts` and seed coverage in
 * `scripts/prepkit-seed/coverage.ts` both read these values, so a computed
 * launch eligibility can never be looser than the public guard.
 */
export const DIRECTORY_GUARD = {
  minimumListings: { best: 8, role: 5, topic: 3, company: 3, language: 5 },
  bestListingTypes: 3,
  bestPublishers: 3,
  roleRoadmapNodes: 8,
  minimumQuestions: { best: 0, role: 0, topic: 8, company: 5, language: 8 },
} as const satisfies {
  minimumListings: Record<DirectoryFamily, number>;
  bestListingTypes: number;
  bestPublishers: number;
  roleRoadmapNodes: number;
  minimumQuestions: Record<DirectoryFamily, number>;
};
const pageSlug = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
const text = z.string().trim().min(1).max(4000);
export const directoryCopy = z
  .object({
    title: text.max(160),
    // Prompt 66 (1.8): an optional reviewed, shorter H1 for a page whose
    // full title is long. `<title>`, metadata, JSON-LD and breadcrumbs keep
    // `title`; a missing value means the H1 is the full title. Never
    // produced by truncating in code.
    displayTitle: text.max(120).optional(),
    description: text.min(60).max(300),
    answer: text.min(80).max(700),
    sections: z
      .array(z.object({ heading: text.max(160), body: text.min(80) }).strict())
      .min(1)
      .max(12),
    faqs: z
      .array(
        z.object({ question: text.max(240), answer: text.min(30) }).strict(),
      )
      .min(2)
      .max(8),
    // 3x prompt 02: one-line reason per curated listing slug. Optional; a
    // missing reason is shown as no reason, never a generated one.
    listingReasons: z.record(pageSlug, text.max(240)).optional(),
  })
  .strict();
export type DirectoryCopy = z.infer<typeof directoryCopy>;
export const directoryEditorial = z
  .object({
    copies: z
      .record(directoryCopy)
      .refine(
        (value) =>
          Object.keys(value).length === locales.length &&
          locales.every((locale) => value[locale]),
      ),
    listingSlugs: z
      .array(z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/))
      .min(3)
      .max(100)
      .refine((slugs) => new Set(slugs).size === slugs.length, {
        message: "Selected listing slugs must be distinct",
      }),
    questionSlugs: z
      .array(z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/))
      .max(100),
    // Content-depth program (2026-12-09): PrepKit-written practice questions
    // the page selects. Counted by the guard on topic and language pages
    // only, and only when they match the page facet; see
    // `countedOriginalQuestions`.
    originalQuestionSlugs: z
      .array(z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/))
      .max(100)
      .refine((slugs) => new Set(slugs).size === slugs.length, {
        message: "Selected original question slugs must be distinct",
      })
      .optional(),
    roadmapSlug: z
      .string()
      .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
      .nullable(),
    companySlug: z
      .string()
      .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
      .nullable(),
    // Editorial review is additional to numerical coverage; source acquisition
    // and approved entity counts alone cannot publish a page.
    criteria: text.min(80),
    reviewedAt: z.string().datetime(),
    related: z
      .array(
        z
          .object({
            family: z.enum(DIRECTORY_FAMILIES),
            slug: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
          })
          .strict(),
      )
      .max(6),
  })
  .strict()
  .superRefine((value, ctx) => {
    const selected = new Set(value.listingSlugs);
    for (const [locale, copy] of Object.entries(value.copies))
      for (const slug of Object.keys(copy.listingReasons ?? {}))
        if (!selected.has(slug))
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["copies", locale, "listingReasons", slug],
            message: "A reason must name a selected listing",
          });
  });
export type DirectoryEditorial = z.infer<typeof directoryEditorial>;
export function directoryPath(family: DirectoryFamily, slug: string) {
  return `/${DIRECTORY_PREFIXES[family]}/${slug}`;
}

/** 3x prompt 14: locale-less family hub path (`/best`, `/roadmaps`, ...). */
export function directoryHubPath(family: DirectoryFamily) {
  return `/${DIRECTORY_PREFIXES[family]}`;
}

/** The topic or language a topic or language page is about. */
export type DirectoryPageFacet = {
  topicId: string | null;
  languageId: string | null;
};

/** Historical URL token for a language id (`cplusplus` is `/languages/cpp`). */
const LANGUAGE_SLUG_TOKENS: Readonly<Record<string, string>> = {
  cpp: "cplusplus",
};

/**
 * The facet a topic or language page serves, derived from its slug the same
 * way `scripts/prepkit-seed/page-candidates.ts` names candidates: a topic
 * page is `<topic>` or `<topic>-for-<role>` (`behavioral-for-software-engineers`),
 * a language page is the language id or its historical token. Any other
 * family, or a slug that names no registry facet, has no facet.
 */
export function directoryPageFacet(
  family: DirectoryFamily,
  slug: string,
): DirectoryPageFacet | null {
  if (family === "topic") {
    const topics: readonly string[] = TOPIC_IDS;
    if (topics.includes(slug)) return { topicId: slug, languageId: null };
    const prefixed = topics
      .filter((topic) => slug.startsWith(`${topic}-for-`))
      .sort((a, b) => b.length - a.length)[0];
    return prefixed ? { topicId: prefixed, languageId: null } : null;
  }
  if (family === "language") {
    const language = LANGUAGE_SLUG_TOKENS[slug] ?? slug;
    return (PROGRAMMING_LANGUAGE_IDS as readonly string[]).includes(language)
      ? { topicId: null, languageId: language }
      : null;
  }
  return null;
}

/** The fields of an approved original question the guard reads. */
export type GuardOriginalQuestion = {
  slug: string;
  topicId: string;
  languageId: string | null;
};

/**
 * Operator decision, 2026-12-09 (content-depth program): topic and language
 * pages may meet `DIRECTORY_GUARD.minimumQuestions` with approved PrepKit
 * original practice questions as well as approved reference questions,
 * because no licensed source supplies enough verified references for most
 * topics and languages. The thresholds themselves are unchanged. An original
 * counts only when the page selects it (`originalQuestionSlugs`), it is
 * approved, and it matches the page facet: same `topicId` on a topic page,
 * same `languageId` on a language page. Originals never count for, and are
 * never rendered on, company pages: they are not reported as asked by any
 * company. Best and role pages have no question minimum.
 */
export function countedOriginalQuestions<T extends GuardOriginalQuestion>(
  family: DirectoryFamily,
  facet: DirectoryPageFacet | null | undefined,
  originals: readonly T[] | undefined,
): T[] {
  if (!facet || !originals?.length) return [];
  const seen = new Set<string>();
  return originals.filter((question) => {
    if (seen.has(question.slug)) return false;
    const matches =
      family === "topic"
        ? facet.topicId !== null && question.topicId === facet.topicId
        : family === "language"
          ? facet.languageId !== null &&
            question.languageId === facet.languageId
          : false;
    if (matches) seen.add(question.slug);
    return matches;
  });
}

/** What the thin-page guard reads from the approved records a page selects. */
export type DirectoryGuardInput = {
  listings: ReadonlyArray<{ type: string; party: string }>;
  questionSlugs: readonly string[];
  /** Approved originals the page selects (2026-12-09); see above. */
  originalQuestions?: readonly GuardOriginalQuestion[];
  /** The page facet from `directoryPageFacet`; originals need one to count. */
  facet?: DirectoryPageFacet | null;
  /** Node count of the selected approved roadmap, or null without one. */
  roadmapNodes: number | null;
  company: {
    processes: number;
    relatedQuestionSlugs: readonly string[];
  } | null;
};

/**
 * The one thin-page guard. The public reader and the audited import both call
 * it with approved records only; an empty result means the page may publish.
 * Thresholds come from `DIRECTORY_GUARD` and are never relaxed per caller.
 */
export function directoryGuardFailures(
  family: DirectoryFamily,
  input: DirectoryGuardInput,
): string[] {
  const failures: string[] = [];
  if (input.listings.length < DIRECTORY_GUARD.minimumListings[family])
    failures.push("listings");
  if (family === "best") {
    if (
      new Set(input.listings.map((item) => item.type)).size <
      DIRECTORY_GUARD.bestListingTypes
    )
      failures.push("types");
    if (
      new Set(input.listings.map((item) => item.party.trim().toLowerCase()))
        .size < DIRECTORY_GUARD.bestPublishers
    )
      failures.push("publishers");
  }
  if (
    family === "role" &&
    (input.roadmapNodes === null ||
      input.roadmapNodes < DIRECTORY_GUARD.roleRoadmapNodes)
  )
    failures.push("roadmap");
  if (
    (family === "topic" || family === "language") &&
    input.questionSlugs.length +
      countedOriginalQuestions(family, input.facet, input.originalQuestions)
        .length <
      DIRECTORY_GUARD.minimumQuestions[family]
  )
    failures.push("questions");
  if (family === "company") {
    const company = input.company;
    if (!company || company.processes === 0) failures.push("company");
    if (
      input.questionSlugs.length < DIRECTORY_GUARD.minimumQuestions.company ||
      input.questionSlugs.some(
        (slug) => !company?.relatedQuestionSlugs.includes(slug),
      )
    )
      failures.push("questions");
  }
  return failures;
}
