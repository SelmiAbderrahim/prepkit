import { z } from "zod";

/**
 * Reviewed PrepKit editorial for a listing (prompt 60).
 *
 * The editorial is PrepKit-authored prose kept apart from the licensed
 * source description. It is bound to the exact source record it was reviewed
 * against (`sourceContentHash` equals the listing attribution's content hash)
 * and is shown only while that binding holds, so an upstream refresh can
 * never pass old advice off as a review of new text. Each claim names the
 * repository file and its SHA-256 that support it. Practice advice is
 * labelled as PrepKit's suggestion, not the source's claim.
 */

export const EDITORIAL_LOCALES = [
  "en",
  "es",
  "fr",
  "de",
  "ar",
  "ru",
  "zh",
  "ja",
] as const;
export type EditorialLocale = (typeof EDITORIAL_LOCALES)[number];

/** These approved collection entries contain list/API facts, not reviews of
 * the linked work. Keep in sync with the offline depth audit's rights scope. */
export const METADATA_ONLY_EDITORIAL_SOURCES = new Set([
  "free-programming-books",
  "awesome-go",
  "awesome-python",
  "awesome-rust",
]);

export const EDITORIAL_LEVELS = [
  "early-career",
  "mid-level",
  "senior",
] as const;
export const EDITORIAL_FORMATS = [
  "article",
  "guide",
  "cheatsheet",
  "checklist",
  "question-list",
  "lesson",
  "reference",
  "repository",
] as const;

/** The same 2,000-character ceiling as a listing description, per locale. */
export const EDITORIAL_MAX_CHARS = 2_000;

const text = (min: number, max: number) =>
  z
    .string()
    .trim()
    .min(min)
    .max(max)
    .refine((value) => !/[<>]/.test(value), "Markup is not allowed");

const editorialCopyShape = z
  .object({
    // Minimums are low enough for Chinese and Japanese, which use far fewer
    // characters than English for the same content.
    summary: text(20, 700),
    coverage: z.array(text(4, 280)).min(1).max(6),
    practice: text(15, 600),
    limitations: text(8, 600),
    access: text(8, 300),
    // 3x prompt 02: what a candidate should know first. Optional so the
    // reviewed prompt 60 records keep their hashes; null or absent means not
    // reviewed, never "no prerequisites".
    prerequisites: z.array(text(4, 280)).min(1).max(4).nullable().optional(),
  })
  .strict();
export type EditorialCopy = z.infer<typeof editorialCopyShape>;
export const editorialCopy = editorialCopyShape.refine(
  (copy) => editorialLength(copy) <= EDITORIAL_MAX_CHARS,
  "Editorial exceeds the per-locale length limit",
);

export const editorialEvidence = z
  .object({
    claim: text(3, 200),
    path: z
      .string()
      .min(1)
      .max(300)
      .refine((value) => !value.startsWith("/") && !value.includes(".."), {
        message: "Repository-relative path required",
      }),
    sha256: z.string().regex(/^[a-f0-9]{64}$/),
    locator: text(1, 200),
  })
  .strict();

export const listingEditorial = z
  .object({
    version: z.literal(1),
    reviewedAt: z.string().datetime(),
    sourceContentHash: z.string().regex(/^[a-f0-9]{64}$/),
    levels: z
      .array(z.enum(EDITORIAL_LEVELS))
      .max(3)
      .transform((values) =>
        EDITORIAL_LEVELS.filter((level) => values.includes(level)),
      ),
    format: z.enum(EDITORIAL_FORMATS),
    locales: z
      .object(
        Object.fromEntries(
          EDITORIAL_LOCALES.map((locale) => [locale, editorialCopy]),
        ) as Record<EditorialLocale, typeof editorialCopy>,
      )
      .strict(),
    evidence: z.array(editorialEvidence).min(1).max(24),
    // 3x prompt 02: why a note stays below the 120-word guide for a narrow
    // resource. Reviewer-facing English; not rendered as candidate copy.
    brevityReason: text(10, 300).nullable().optional(),
  })
  .strict();
export type ListingEditorial = z.infer<typeof listingEditorial>;

export function editorialLength(copy: EditorialCopy) {
  return [
    copy.summary,
    ...copy.coverage,
    copy.practice,
    copy.limitations,
    copy.access,
    ...(copy.prerequisites ?? []),
  ].join("\n").length;
}

/** English editorial text indexed by the listing search vector. */
export function editorialSearchText(editorial: ListingEditorial | null) {
  if (!editorial) return "";
  const copy = editorial.locales.en;
  return [copy.summary, ...copy.coverage, ...(copy.prerequisites ?? [])]
    .join(" ")
    .slice(0, 4_000);
}

/** Key-order independent JSON used to hash an editorial. */
export function canonicalEditorialJson(value: unknown): string {
  return JSON.stringify(canonical(value));
}

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, item]) => [key, canonical(item)]),
    );
  return value;
}

/** Editorial is public only while it matches the reviewed source record. */
export function currentEditorial(
  editorial: unknown,
  attribution: { contentHash: string | null },
): ListingEditorial | null {
  const parsed = listingEditorial.safeParse(editorial);
  if (!parsed.success || !attribution.contentHash) return null;
  return parsed.data.sourceContentHash === attribution.contentHash
    ? parsed.data
    : null;
}
