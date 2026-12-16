/**
 * Directory search entity kinds (prompt 61 P1.6). Browser-safe: no zod, no
 * server imports.
 *
 * A roadmap is a directory entity kind, not a listing resource type. It is
 * served by its own roadmap search over the roadmap aggregate and never
 * appears as a listing row, so `LISTING_TYPE_IDS` and the listing search
 * contract stay unchanged. The search page selects the kind with the
 * `kind` URL parameter; an absent or unknown value means listings (the
 * legacy behavior).
 */
import { SEARCH_FILTER_KEYS, type SearchFilterKey } from "./navigation";
import type { RoadmapAttribution } from "./roadmaps";
import { analyzeSearchQuery } from "./search-synonyms";

export const DIRECTORY_KINDS = ["listing", "roadmap"] as const;
export type DirectoryKind = (typeof DIRECTORY_KINDS)[number];

/** Unknown, repeated or missing values fall back to listings. */
export function parseDirectoryKind(value: unknown): DirectoryKind {
  const raw = Array.isArray(value) ? value[0] : value;
  return raw === "roadmap" ? "roadmap" : "listing";
}

/**
 * Listing facets that map onto roadmap columns. Every other listing facet
 * (type, category, difficulty, price, language, company) has no roadmap
 * equivalent; the page shows it as not applied, with a way to remove it,
 * instead of silently ignoring it.
 */
export const ROADMAP_FILTER_KEYS = [
  "role",
  "topic",
] as const satisfies readonly SearchFilterKey[];

/**
 * Listing facets the roadmap kind cannot apply: every facet but role and
 * topic, and role or topic with more than one value (a roadmap has one of
 * each). They are named to the visitor, never silently dropped.
 */
export function unsupportedRoadmapFilters(
  current: Partial<
    Record<SearchFilterKey, string | readonly string[] | undefined>
  >,
): SearchFilterKey[] {
  return SEARCH_FILTER_KEYS.filter((key) => {
    const value = current[key];
    const count = !value ? 0 : typeof value === "string" ? 1 : value.length;
    return (
      count > 0 &&
      (!(ROADMAP_FILTER_KEYS as readonly string[]).includes(key) || count > 1)
    );
  });
}

/**
 * Words that name the entity kind itself. "backend roadmap" is a request
 * for backend roadmaps, so these words narrow the kind, not the text.
 */
export const ROADMAP_KIND_TERMS = [
  "roadmap",
  "roadmaps",
  "ロードマップ",
  "路线图",
  "路線圖",
] as const;

export const ROADMAP_SEARCH_MAX_TERMS = 8;
export const ROADMAP_SEARCH_MAX_TERM_LENGTH = 80;

/** Bounded, de-duplicated lower-case terms without the kind words. */
export function roadmapSearchTerms(query: string): string[] {
  const kind = new Set<string>(ROADMAP_KIND_TERMS);
  const terms: string[] = [];
  for (const raw of query.toLowerCase().split(/\s+/)) {
    const term = raw.trim().slice(0, ROADMAP_SEARCH_MAX_TERM_LENGTH);
    if (!term || kind.has(term) || terms.includes(term)) continue;
    terms.push(term);
    if (terms.length === ROADMAP_SEARCH_MAX_TERMS) break;
  }
  return terms;
}

/**
 * Prompt 65: how a text query matches roadmaps. A roadmap matches when every
 * literal term occurs in its title, description, role or topic, or when the
 * query names a recognized subject (a listing-search synonym such as "FDE"
 * or "forward deployed software engineer") whose topic is the roadmap's
 * topic and every other term still occurs. The subject path only adds
 * roadmaps; the literal path is unchanged.
 */
export function roadmapSearchPlan(query: string): {
  terms: string[];
  subjectTopics: string[];
  subjectTerms: string[];
} {
  const terms = roadmapSearchTerms(query);
  const analysis = analyzeSearchQuery(query);
  const subjectTopics = [
    ...new Set(analysis.synonyms.flatMap((synonym) => synonym.topics)),
  ].sort();
  return {
    terms,
    subjectTopics: terms.length ? subjectTopics : [],
    subjectTerms: subjectTopics.length
      ? roadmapSearchTerms(analysis.tokens.join(" "))
      : [],
  };
}

/** True when the query names the roadmap kind ("roadmap", "ML roadmaps"). */
export function mentionsRoadmapKind(query: string): boolean {
  const kind = new Set<string>(ROADMAP_KIND_TERMS);
  return query
    .toLowerCase()
    .split(/\s+/)
    .some((term) => kind.has(term));
}

/** One approved roadmap as the public search and index read it. */
export type RoadmapHit = {
  id: string;
  slug: string;
  title: string;
  description: string;
  roleId: string;
  topicId: string | null;
  origin: "original" | "derived";
  license: string | null;
  sourceRepo: string | null;
  sourceCommit: string | null;
  lastSynced: string | null;
  attribution: RoadmapAttribution;
  nodeCount: number;
  /** Trackable steps shown to readers (prompt 64 P0-3). */
  stepCount: number;
};

/**
 * Typed result of a directory search. Phase 3 renders mixed result lists
 * from this union; today each search page renders one kind at a time.
 */
export type DirectoryHit<Listing = unknown> =
  | { kind: "listing"; listing: Listing }
  | { kind: "roadmap"; roadmap: RoadmapHit; href: string };

/** Locale-less public path of a roadmap. The detail route resolves it to the
 * embedding role page when one exists. */
export function roadmapPath(slug: string): string {
  return `/roadmaps/${encodeURIComponent(slug)}`;
}

/** Adapter from a roadmap search row to the directory hit union. */
export function roadmapDirectoryHit(roadmap: RoadmapHit): DirectoryHit {
  return { kind: "roadmap", roadmap, href: roadmapPath(roadmap.slug) };
}
