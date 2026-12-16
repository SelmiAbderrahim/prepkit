import { isPermanentlyLinkOnly } from "./ingestion";
import {
  METADATA_ONLY_EDITORIAL_SOURCES,
  currentEditorial,
} from "./listing-editorial";
import { SOURCE_REPOSITORY_REGISTRY } from "./registries";

/** Reference-only records remain discoverable links, never index targets. */
export function isReferenceOnlyListing(listing: {
  sourceRepo: string | null;
  url: string;
}) {
  return (
    SOURCE_REPOSITORY_REGISTRY.find(
      (source) => source.id === listing.sourceRepo,
    )?.classification === "LINK_ONLY" ||
    isPermanentlyLinkOnly({ url: listing.url })
  );
}

/**
 * The reviewed PrepKit notes a listing page renders. Link-only listings and
 * metadata-only collection sources (Free Programming Books, awesome lists)
 * never render notes: their rights scope covers list facts, not a review of
 * the linked work, so any stored narrative stays off the page.
 */
export function renderedListingEditorial(listing: {
  sourceRepo: string | null;
  url: string;
  editorial?: unknown;
  attribution: { contentHash: string | null };
}) {
  if (
    isReferenceOnlyListing(listing) ||
    METADATA_ONLY_EDITORIAL_SOURCES.has(listing.sourceRepo ?? "")
  )
    return null;
  return currentEditorial(listing.editorial, listing.attribution);
}

/**
 * Content-depth 2026-12-10: a metadata-only listing page with no reviewed
 * PrepKit notes adds nothing a search result needs beyond its title and
 * link. It stays public and attributed but is `noindex, follow` and leaves
 * the sitemap, IndexNow and the feed. Because metadata-only sources never
 * render notes (`renderedListingEditorial`), every approved listing from one
 * is thin; reviewed notes elsewhere keep a page indexable.
 */
export function isThinMetadataListing(listing: {
  sourceRepo: string | null;
  url: string;
}) {
  return (
    !isReferenceOnlyListing(listing) &&
    METADATA_ONLY_EDITORIAL_SOURCES.has(listing.sourceRepo ?? "")
  );
}

export const SEO_FAMILIES = [
  "pages",
  "listings",
  "companies",
  "questions",
  "roadmaps",
  "programmatic",
  "legal",
] as const;
export type SeoFamily = (typeof SEO_FAMILIES)[number];
export const SITEMAP_PAGE_SIZE = 40000;

export function escapeXml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}
