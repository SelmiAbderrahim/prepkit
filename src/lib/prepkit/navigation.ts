/** Browser-safe URL helpers. Keep registry data and role policy out of this module. */
import {
  type Locale,
  isLocale,
  prefixLocale,
  stripLocale,
} from "@/lib/i18n/config";

/** Locale-less paths owned by the PrepKit shells (prompt 29). */
export const PREPKIT_PATHS = {
  search: "/search",
  signIn: "/sign-in",
  signInSent: "/sign-in/sent",
  signInVerify: "/sign-in/verify",
  signInComplete: "/sign-in/complete",
  signOut: "/sign-out",
  sessionExpired: "/session-expired",
  member: "/member",
  faq: "/faq",
  // Public directory indexes (prompt 61).
  roadmaps: "/roadmaps",
  questions: "/questions",
  // Content-depth program (2026-12-09): PrepKit original practice questions.
  questionPractice: "/questions/practice",
  companies: "/companies",
  companyPolicies: "/companies/ai-policies",
  // Prompt 68: the path picker, a static page under the roadmap family.
  roadmapStart: "/roadmaps/start",
  // Prompt 71 P7.5: the public help pages (`/help`, `/help/<topic>`).
  help: "/help",
} as const;

/** True for the locale home (`/en`, `/ar/`, `/en?x=1`), false for any child path. */
export function isLocaleRoot(path: string): boolean {
  return /^\/[a-z]{2}\/?(?:[?#].*)?$/.test(path);
}

/**
 * Static pages that live under a detail family prefix (`/companies/<slug>`).
 * The detail slug guards in the middleware and the public layout must let
 * them through instead of resolving them as a slug.
 */
const STATIC_FAMILY_CHILDREN: ReadonlySet<string> = new Set([
  PREPKIT_PATHS.companyPolicies,
  PREPKIT_PATHS.questionPractice,
  PREPKIT_PATHS.roadmapStart,
]);

export function isStaticFamilyChild(prefix: string, slug: string): boolean {
  return STATIC_FAMILY_CHILDREN.has(`/${prefix}/${slug}`);
}

/** True for the search results route in any locale, with or without a query. */
export function isSearchPath(path: string): boolean {
  return /^\/[a-z]{2}\/search\/?(?:[?#].*)?$/.test(path);
}

/** True for the sign-in route and its sub-steps (`/sent`, `/verify`). */
export function isSignInPath(path: string): boolean {
  return /^\/[a-z]{2}\/sign-in(?:\/[^?#]*)?(?:[?#].*)?$/.test(path);
}

// ── Safe return destinations ────────────────────────────────────────────────

export const MAX_RETURN_PATH_LENGTH = 512;

const PLACEHOLDER_ORIGIN = "http://prepkit.invalid";

/** Paths that must never be a return target (loops or non-page surfaces). */
const BLOCKED_RETURN_PREFIXES = [
  "/api",
  "/_next",
  PREPKIT_PATHS.signIn,
  PREPKIT_PATHS.signOut,
  PREPKIT_PATHS.sessionExpired,
] as const;

/**
 * Accept only a same-origin, locale-prefixed page path with its query.
 * Returns null for absolute URLs, protocol-relative or backslash tricks,
 * control characters, over-long values, API and auth-flow paths. A path
 * without a locale prefix gains the current locale; the hash is dropped.
 */
export function safeReturnPath(raw: unknown, locale: Locale): string | null {
  if (typeof raw !== "string") return null;
  if (raw.length === 0 || raw.length > MAX_RETURN_PATH_LENGTH) return null;
  if (!raw.startsWith("/") || raw.startsWith("//")) return null;
  if (raw.includes("\\")) return null;
  // biome-ignore lint/suspicious/noControlCharactersInRegex: rejecting them is the point.
  if (/[\u0000-\u001f\u007f]/.test(raw)) return null;

  // With a fixed valid base and a slash-prefixed string, URL construction is
  // total after the checks above; keeping an unreachable catch made the
  // return-path contract impossible to cover exhaustively.
  const url = new URL(raw, PLACEHOLDER_ORIGIN);
  const localeEnd = url.pathname.indexOf("/", 1);
  const first =
    localeEnd === -1 ? url.pathname.slice(1) : url.pathname.slice(1, localeEnd);
  const pathname = isLocale(first)
    ? url.pathname
    : prefixLocale(url.pathname, locale);
  const bare = stripLocale(pathname) || "/";
  for (const prefix of BLOCKED_RETURN_PREFIXES) {
    if (bare === prefix || bare.startsWith(`${prefix}/`)) return null;
  }
  const value = `${pathname}${url.search}`;
  return value.length <= MAX_RETURN_PATH_LENGTH ? value : null;
}

/** `/sign-in?next=…` (or another auth-flow path) for a validated return. */
export function authFlowHref(
  locale: Locale,
  path: string,
  next: string | null,
  extra: Record<string, string> = {},
): string {
  const params = new URLSearchParams(extra);
  if (next) params.set("next", next);
  const query = params.toString();
  return `${prefixLocale(path, locale)}${query ? `?${query}` : ""}`;
}

// ── Locale switching ────────────────────────────────────────────────────────

/** Same route and query in another locale. */
export function localizedHref(
  pathname: string,
  search: string,
  target: Locale,
): string {
  const bare = stripLocale(pathname) || "/";
  const query = search && !search.startsWith("?") ? `?${search}` : search;
  return `${prefixLocale(bare, target)}${query}`;
}

// ── Search and category navigation ──────────────────────────────────────────

export const SEARCH_FILTER_KEYS = [
  "type",
  "category",
  "topic",
  "role",
  "difficulty",
  "price",
  "language",
  "company",
] as const;
export type SearchFilterKey = (typeof SEARCH_FILTER_KEYS)[number];
/**
 * `/search` URL state. A facet holds one value or several (prompt 61 P3.5:
 * repeated params, `?topic=a&topic=b`); `page` addresses a page of the
 * current results. Prompt 70 P1-4 retired the `rev` revision pin: links
 * never carry it and middleware drops it with a permanent redirect.
 */
export type SearchParamsInput = Partial<
  Record<SearchFilterKey, string | readonly string[] | undefined> &
    Record<"q" | "sort", string | undefined> & { page?: number }
>;

/** The sorts `/search` exposes (prompt 61 P3.6), relevance first. */
export const SEARCH_SORTS = [
  "relevance",
  "newest",
  "difficulty_asc",
  "difficulty_desc",
  "free_first",
  "checked",
] as const;
export type SearchSortId = (typeof SEARCH_SORTS)[number];

/** A facet's values as a sorted, unique list. */
export function facetValuesOf(
  params: SearchParamsInput,
  key: SearchFilterKey,
): string[] {
  const value = params[key];
  if (!value) return [];
  return [...new Set(typeof value === "string" ? [value] : value)]
    .filter(Boolean)
    .sort();
}

/** Toggle one facet value, keeping the rest of the selection. */
export function toggleFacetValue(
  params: SearchParamsInput,
  key: SearchFilterKey,
  value: string,
): SearchParamsInput {
  const current = facetValuesOf(params, key);
  const next = current.includes(value)
    ? current.filter((item) => item !== value)
    : [...current, value];
  return { ...params, [key]: next, page: undefined };
}

export const SEARCH_QUERY_MAX_LENGTH = 160;

/** Build a `/search` URL; empty values are omitted, key order is stable. */
export function searchHref(locale: Locale, params: SearchParamsInput): string {
  const query = new URLSearchParams();
  const q = params.q?.trim();
  if (q) query.set("q", q.slice(0, SEARCH_QUERY_MAX_LENGTH));
  for (const key of SEARCH_FILTER_KEYS)
    for (const value of facetValuesOf(params, key)) query.append(key, value);
  if (
    params.sort &&
    params.sort !== "relevance" &&
    (SEARCH_SORTS as readonly string[]).includes(params.sort)
  )
    query.set("sort", params.sort);
  if (params.page && params.page > 1) query.set("page", String(params.page));
  const text = query.toString();
  return `${prefixLocale(PREPKIT_PATHS.search, locale)}${text ? `?${text}` : ""}`;
}

/**
 * Prompt 64 P1-8: `category=` is the retired name of `topic=` on `/search`.
 * Returns the permanent destination (values merged into `topic`, every
 * other parameter kept) or null when the URL needs no move.
 */
export function retiredSearchParamTarget(
  pathname: string,
  search: string,
): string | null {
  if (!/^\/[a-z]{2}\/search\/?$/.test(pathname)) return null;
  const params = new URLSearchParams(search);
  if (!params.has("category")) return null;
  const topics = new Set([
    ...params.getAll("topic"),
    ...params.getAll("category"),
  ]);
  params.delete("category");
  params.delete("topic");
  for (const topic of topics) if (topic) params.append("topic", topic);
  const query = params.toString();
  return `${pathname.replace(/\/$/, "")}${query ? `?${query}` : ""}`;
}
