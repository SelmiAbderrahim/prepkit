import { LISTING_TYPE_IDS, type ListingTypeId } from "./registries";
import type { FavoriteTargetType } from "./roadmap-constants";

/**
 * Prompt 62 P1-24: PrepKit labels two separate axes, and each has one
 * catalog home. Never show one axis's label in place of the other.
 *
 * - Listing type (`prepkit_listings.type`): the format of a listed work,
 *   such as a book, course or repository. "resource" is the general format
 *   for a guide or article and is labeled that way, so it never reads as the
 *   item kind below.
 * - Item kind (favorite and report target type): which PrepKit record it is,
 *   a resource (listing), company, question or roadmap. `one` labels a
 *   single item, `other` a group such as a filter.
 *
 * Keys are full catalog paths; resolve them with a root translator
 * (`getTranslations({ locale })`).
 */
export const LISTING_TYPE_LABEL_KEYS = {
  resource: "prepkit.registries.listingTypes.resource",
  course: "prepkit.registries.listingTypes.course",
  book: "prepkit.registries.listingTypes.book",
  repo: "prepkit.registries.listingTypes.repo",
  tool: "prepkit.registries.listingTypes.tool",
  community: "prepkit.registries.listingTypes.community",
  newsletter: "prepkit.registries.listingTypes.newsletter",
  youtube: "prepkit.registries.listingTypes.youtube",
  jobboard: "prepkit.registries.listingTypes.jobboard",
  unknown: "prepkit.registries.listingTypes.unknown",
} as const satisfies Record<ListingTypeId, string>;

/** An unregistered type reads as "Unknown" rather than a raw id. */
export function listingTypeLabelKey(type: string) {
  return (LISTING_TYPE_IDS as readonly string[]).includes(type)
    ? LISTING_TYPE_LABEL_KEYS[type as ListingTypeId]
    : LISTING_TYPE_LABEL_KEYS.unknown;
}

/**
 * The same listing-type label relative to the `prepkit` namespace, for
 * components that hold a `prepkit` translator (cards, search results,
 * detail, the homepage directory tile).
 */
export function listingTypeKeyInPrepkit(type: string) {
  return listingTypeLabelKey(type).slice(
    "prepkit.".length,
  ) as `registries.listingTypes.${ListingTypeId}`;
}

export const ITEM_KIND_LABEL_KEYS = {
  listing: {
    one: "prepkit.taxonomy.itemKinds.listing.one",
    other: "prepkit.taxonomy.itemKinds.listing.other",
  },
  company: {
    one: "prepkit.taxonomy.itemKinds.company.one",
    other: "prepkit.taxonomy.itemKinds.company.other",
  },
  question: {
    one: "prepkit.taxonomy.itemKinds.question.one",
    other: "prepkit.taxonomy.itemKinds.question.other",
  },
  roadmap: {
    one: "prepkit.taxonomy.itemKinds.roadmap.one",
    other: "prepkit.taxonomy.itemKinds.roadmap.other",
  },
} as const satisfies Record<FavoriteTargetType, { one: string; other: string }>;

export function itemKindLabelKey(
  kind: FavoriteTargetType,
  count: "one" | "other" = "one",
) {
  return ITEM_KIND_LABEL_KEYS[kind][count];
}
