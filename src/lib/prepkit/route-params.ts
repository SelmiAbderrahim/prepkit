/**
 * Prompt 70 P1-4/P1-5: one query-parameter schema per route that reads its
 * search params, and the redirect rules built on them.
 *
 * - A syntactically invalid value (wrong type, unknown registry value,
 *   oversized, empty, repeated where one is allowed) is dropped with a
 *   permanent 308 redirect, done in middleware before anything streams.
 * - A retired parameter (`rev`, the old pagination revision pin) is dropped
 *   the same way.
 * - Unknown parameters are ignored: never redirected, never echoed into
 *   links (link builders only write declared parameters).
 * - A page number past the last page is a 307 to the last page; only the
 *   page knows the count, so it calls `lastPageHref`.
 *
 * Pure and dependency-light: the middleware bundle imports it.
 */
import { z } from "zod";

import { ALLOWS_AI_VALUES } from "./companies";
import {
  SEARCH_FILTER_KEYS,
  SEARCH_QUERY_MAX_LENGTH,
  SEARCH_SORTS,
} from "./navigation";
import {
  QUESTION_FILTER_KEYS,
  QUESTION_INDEX_MAX_PAGE,
  questionIndexFilters,
} from "./question-modes";
import {
  CATEGORY_IDS,
  DIFFICULTY_LEVEL_IDS,
  LISTING_TYPE_IDS,
  PROGRAMMING_LANGUAGE_IDS,
  ROLE_IDS,
  TOPIC_IDS,
} from "./registries";
import { FAVORITE_TARGET_TYPES } from "./roadmap-constants";
import { SCENARIO_MODES } from "./scenarios";

/** One parameter: its value schema and whether it may repeat. */
type ParamRule = { schema: z.ZodType<unknown>; repeat?: boolean };
type RouteRule = {
  id: string;
  /** Matches the path without its locale prefix, e.g. `/search`. */
  path: RegExp;
  params: Record<string, ParamRule>;
  /** Dropped whatever their value. */
  retired?: readonly string[];
};

const oneOf = (values: readonly string[]) =>
  z.string().refine((value) => values.includes(value));
const pageNumber = (max: number) =>
  z
    .string()
    .regex(/^\d{1,4}$/)
    .refine((value) => Number(value) >= 1 && Number(value) <= max);
const slugValue = z
  .string()
  .max(80)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);

/** The search page's own facet registries (prompt 64 P1-8: topic ∪ category). */
export const SEARCH_PARAM_RULES: Record<string, ParamRule> = {
  q: {
    schema: z
      .string()
      .trim()
      .min(1)
      .max(SEARCH_QUERY_MAX_LENGTH * 4),
  },
  type: { schema: oneOf(LISTING_TYPE_IDS), repeat: true },
  topic: {
    schema: oneOf([...new Set([...TOPIC_IDS, ...CATEGORY_IDS])]),
    repeat: true,
  },
  role: { schema: oneOf(ROLE_IDS), repeat: true },
  difficulty: { schema: oneOf(DIFFICULTY_LEVEL_IDS), repeat: true },
  price: { schema: oneOf(["free", "freemium", "paid"]), repeat: true },
  language: { schema: oneOf(PROGRAMMING_LANGUAGE_IDS), repeat: true },
  company: { schema: slugValue, repeat: true },
  sort: {
    schema: oneOf(SEARCH_SORTS),
  },
  // Any page number is syntactically valid; one past the last page (or
  // past SEARCH_MAX_PAGE) is a 307 from the page, not a 308 here.
  page: { schema: pageNumber(9999) },
  kind: { schema: oneOf(["listing", "roadmap"]) },
  cursor: { schema: z.string().regex(/^[A-Za-z0-9_-]{1,2000}$/) },
  /** Prompt 70 P1-1: facet groups the rail shows in full. */
  more: { schema: oneOf(SEARCH_FILTER_KEYS), repeat: true },
};

export const ROUTE_PARAM_RULES: readonly RouteRule[] = [
  {
    id: "search",
    path: /^\/(?:search|categories\/[^/]+|types\/[^/]+)\/?$/,
    params: SEARCH_PARAM_RULES,
    retired: ["rev"],
  },
  {
    id: "questions",
    path: /^\/questions\/?$/,
    params: {
      ...Object.fromEntries(
        QUESTION_FILTER_KEYS.map((key) => [
          key,
          { schema: z.string().pipe(questionIndexFilters.shape[key]) },
        ]),
      ),
      page: { schema: pageNumber(QUESTION_INDEX_MAX_PAGE) },
    },
  },
  {
    id: "aiPolicies",
    path: /^\/companies\/ai-policies\/?$/,
    params: { policy: { schema: oneOf(ALLOWS_AI_VALUES) } },
  },
  {
    id: "aiRounds",
    path: /^\/ai-rounds\/?$/,
    params: { mode: { schema: oneOf(SCENARIO_MODES) } },
  },
  {
    id: "memberSaved",
    path: /^\/member\/saved\/?$/,
    params: {
      type: { schema: oneOf(FAVORITE_TARGET_TYPES) },
      page: { schema: pageNumber(1000) },
    },
  },
  {
    id: "practiceHistory",
    path: /^\/member\/interviews\/history\/?$/,
    params: { cursor: { schema: z.string().min(1).max(200) } },
  },
];

const LOCALE_PREFIX = /^\/([a-z]{2})(?=\/|$)/;

/** The rule for a localized pathname, if its route reads parameters. */
export function routeParamRule(pathname: string): RouteRule | null {
  const match = LOCALE_PREFIX.exec(pathname);
  if (!match) return null;
  const rest = pathname.slice(match[0].length) || "/";
  return ROUTE_PARAM_RULES.find((rule) => rule.path.test(rest)) ?? null;
}

/**
 * The permanent destination for a URL with invalid or retired parameters,
 * or null when every declared parameter is valid. Order and unknown
 * parameters are kept.
 */
export function invalidParamTarget(
  pathname: string,
  search: string,
): string | null {
  const rule = routeParamRule(pathname);
  if (!rule) return null;
  const params = new URLSearchParams(search);
  const next = new URLSearchParams();
  const kept = new Map<string, string[]>();
  let changed = false;
  for (const [key, value] of params) {
    if (rule.retired?.includes(key)) {
      changed = true;
      continue;
    }
    const param = rule.params[key];
    if (!param) {
      next.append(key, value);
      continue;
    }
    const values = kept.get(key) ?? [];
    // A single-valued parameter keeps its first value; a repeatable one
    // drops exact repeats.
    const extra = param.repeat ? values.includes(value) : values.length > 0;
    if (extra || !param.schema.safeParse(value).success) {
      changed = true;
      continue;
    }
    kept.set(key, [...values, value]);
    next.append(key, value);
  }
  if (!changed) return null;
  const query = next.toString();
  return `${pathname}${query ? `?${query}` : ""}`;
}

/**
 * Prompt 70 P1-5: the 307 destination when `page` is past the last page,
 * or null when it is not. The page count changes with the catalog, so the
 * redirect is temporary. Page 1 drops the parameter.
 */
export function lastPageHref(
  pathname: string,
  search: string | URLSearchParams,
  lastPage: number,
): string | null {
  const params = new URLSearchParams(search);
  const page = Number(params.get("page"));
  const last = Math.max(1, Math.floor(lastPage));
  if (!Number.isInteger(page) || page <= last) return null;
  params.delete("rev");
  if (last === 1) params.delete("page");
  else params.set("page", String(last));
  const query = params.toString();
  return `${pathname}${query ? `?${query}` : ""}`;
}
