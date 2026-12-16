import { z } from "zod";

import { LISTING_TYPE_IDS } from "./registries";
import { slugify } from "./slugs";

export const LISTING_STATUSES = [
  "pending",
  "approved",
  "rejected",
  "retired",
] as const;
export type ListingStatus = (typeof LISTING_STATUSES)[number];
export const LISTING_TRANSITIONS: Record<
  ListingStatus,
  readonly ListingStatus[]
> = {
  pending: ["approved", "rejected", "retired"],
  approved: ["retired"],
  rejected: ["pending", "retired"],
  retired: ["pending"],
};
export function canTransitionListing(from: ListingStatus, to: ListingStatus) {
  return from === to || LISTING_TRANSITIONS[from].includes(to);
}
const id = z.string().min(1).max(80);
const ids = z
  .array(id)
  .max(30)
  .transform((values) => [...new Set(values)].sort());
export const listingSlug = id.refine((value) => slugify(value) === value);
const url = z
  .string()
  .max(2048)
  .url()
  .refine((value) => {
    try {
      const parsed = new URL(value);
      return (
        ["https:", "http:"].includes(parsed.protocol) &&
        !parsed.username &&
        !parsed.password
      );
    } catch {
      return false;
    }
  });
export const listingAttribution = z
  .object({
    sourceUrl: url,
    party: z.string().trim().min(1).max(200),
    notice: z.string().max(2000),
    licenseSnapshotHash: z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .nullable(),
    acquisitionMethod: z.enum([
      "manual",
      "git",
      "github-api",
      "firecrawl",
      "submission",
    ]),
    contentHash: z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .nullable(),
    modificationNote: z.string().max(500),
    section: z.enum(["directory", "share-alike"]),
  })
  .strict();
export const listingData = z
  .object({
    slug: listingSlug,
    title: z.string().trim().min(1).max(200),
    description: z.string().trim().min(1).max(2000),
    publisher: z.string().trim().min(1).max(200).nullable().optional(),
    url,
    type: z.enum(LISTING_TYPE_IDS),
    difficulty: id,
    priceModel: z.enum(["free", "freemium", "paid", "unknown"]),
    priceMinor: z.number().int().min(0).max(2147483647).nullable(),
    currency: z
      .string()
      .regex(/^[A-Z]{3}$/)
      .nullable(),
    featured: z.boolean().default(false),
    sponsored: z.boolean().default(false),
    disclosure: z.string().trim().max(500).nullable(),
    promotionEndsAt: z
      .string()
      .datetime({ offset: true })
      .nullable()
      .default(null),
    sourceRepo: id.nullable(),
    sourceCommit: z
      .string()
      .regex(/^[a-f0-9]{40}$/)
      .nullable(),
    license: id.nullable(),
    lastSynced: z.string().datetime({ offset: true }).nullable(),
    contentMode: z.enum(["original", "derived"]),
    attribution: listingAttribution,
    categories: ids,
    tags: ids,
    roles: ids,
    languages: ids,
  })
  .strict()
  .superRefine((value, ctx) => {
    if (
      (value.sourceRepo === null || value.license === null) &&
      !(
        value.sourceRepo === null &&
        value.license === null &&
        value.sourceCommit === null &&
        value.contentMode === "original" &&
        ["firecrawl", "submission"].includes(
          value.attribution.acquisitionMethod,
        ) &&
        value.lastSynced &&
        value.attribution.contentHash &&
        value.attribution.licenseSnapshotHash === null &&
        value.attribution.section === "directory"
      )
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Invalid factual provenance",
      });
    }
    if (
      (value.priceMinor === null) !== (value.currency === null) ||
      (value.priceModel === "free" &&
        value.priceMinor !== null &&
        value.priceMinor !== 0) ||
      (value.priceModel === "unknown" && value.priceMinor !== null) ||
      (value.sponsored && !value.disclosure) ||
      (value.promotionEndsAt !== null && !value.featured && !value.sponsored) ||
      (value.contentMode === "derived" &&
        (!value.sourceCommit ||
          !value.lastSynced ||
          !value.attribution.contentHash ||
          !value.attribution.licenseSnapshotHash))
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Invalid listing metadata",
      });
    }
  });
export type ListingData = z.infer<typeof listingData>;
/**
 * Admin editor contract (prompt 39): a featured or sponsored placement needs
 * disclosure text and an end date. Submission approval keeps `listingData`.
 */
export const listingEditorData = listingData.superRefine((value, ctx) => {
  if (
    (value.featured || value.sponsored) &&
    (!value.disclosure || !value.promotionEndsAt)
  ) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["promotionEndsAt"],
      message: "Promotion needs disclosure and an end date",
    });
  }
});
/** Prompt 61 P3.5: a facet takes one value (legacy URLs) or a bounded list.
 * Values are deduplicated and sorted, so equal selections share a cache key. */
export const SEARCH_FACET_MAX_VALUES = 10;
function facetValues<T extends z.ZodTypeAny>(item: T) {
  return z
    .union([item, z.array(item).max(SEARCH_FACET_MAX_VALUES)])
    .transform((value) => {
      const list = (Array.isArray(value) ? value : [value]) as string[];
      return [...new Set(list)].sort();
    })
    .optional();
}
/** Prompt 61 P3.6 sort ids. Relevance is the default; "checked" predates it. */
export const LISTING_SORTS = [
  "relevance",
  "newest",
  "checked",
  "difficulty_asc",
  "difficulty_desc",
  "free_first",
] as const;
export type ListingSort = (typeof LISTING_SORTS)[number];
/** Random-access pages are bounded (100 x 100 rows at most). */
export const SEARCH_MAX_PAGE = 100;
export const listingSearch = z
  .object({
    query: z.string().trim().max(160).default(""),
    sort: z.enum(LISTING_SORTS).optional(),
    type: facetValues(z.enum(LISTING_TYPE_IDS)),
    category: facetValues(id),
    topic: facetValues(id),
    role: facetValues(id),
    difficulty: facetValues(id),
    price: facetValues(z.enum(["free", "freemium", "paid", "unknown"])),
    language: facetValues(id),
    company: facetValues(listingSlug),
    limit: z.number().int().min(1).max(100).default(20),
    cursor: z.string().max(2000).optional(),
    /** 1-based page (never together with a cursor), served from the listing
     * revision it was linked from. */
    page: z.number().int().min(1).max(SEARCH_MAX_PAGE).optional(),
    /** Listing revision a page link was built from; a mismatch is stale. */
    revision: z
      .string()
      .regex(/^\d{1,20}$/)
      .optional(),
  })
  .strict();
/** Parsed search input; internal callers may omit every optional field. */
export type ListingSearch = z.output<typeof listingSearch>;
/** Facet keys of the listing search, in display order. */
export const LISTING_FACET_KEYS = [
  "type",
  "category",
  "topic",
  "role",
  "difficulty",
  "price",
  "language",
  "company",
] as const;
export type ListingFacetKey = (typeof LISTING_FACET_KEYS)[number];
