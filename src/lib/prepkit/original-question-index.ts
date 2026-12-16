/**
 * URL contract for the PrepKit original practice question routes
 * (content-depth program, 2026-12-09). Browser-safe: no registry data beyond
 * the fixed id lists, no database access.
 */
import {
  ORIGINAL_QUESTION_DIFFICULTIES,
  ORIGINAL_QUESTION_KINDS,
  type OriginalQuestionKind,
} from "@/lib/prepkit/original-questions";
import { PROGRAMMING_LANGUAGE_IDS, TOPIC_IDS } from "@/lib/prepkit/registries";

export const ORIGINAL_QUESTION_INDEX_PATH = "/questions/practice";
export const ORIGINAL_QUESTION_PAGE_SIZE = 60;
export const ORIGINAL_QUESTION_MAX_PAGE = 100;
/** Related originals shown on a detail page. */
export const ORIGINAL_QUESTION_RELATED_LIMIT = 6;

export type OriginalQuestionDifficulty =
  (typeof ORIGINAL_QUESTION_DIFFICULTIES)[number];

export type OriginalQuestionFilters = {
  topic?: string;
  language?: string;
  kind?: OriginalQuestionKind;
  difficulty?: OriginalQuestionDifficulty;
};

export const ORIGINAL_QUESTION_FILTER_KEYS = [
  "topic",
  "language",
  "kind",
  "difficulty",
] as const;
export type OriginalQuestionFilterKey =
  (typeof ORIGINAL_QUESTION_FILTER_KEYS)[number];

export type ParsedOriginalQuestionParams = {
  filters: OriginalQuestionFilters;
  page: number;
  /** Parameter names whose value was dropped. Values are never echoed. */
  ignored: string[];
};

/** Read lazily so importing this module never touches the registries. */
function allowed(key: OriginalQuestionFilterKey): readonly string[] {
  return key === "topic"
    ? TOPIC_IDS
    : key === "language"
      ? PROGRAMMING_LANGUAGE_IDS
      : key === "kind"
        ? ORIGINAL_QUESTION_KINDS
        : ORIGINAL_QUESTION_DIFFICULTIES;
}

/** Validates and bounds the index query. Unknown values are dropped. */
export function parseOriginalQuestionParams(
  query: Record<string, string | string[] | undefined>,
): ParsedOriginalQuestionParams {
  const filters: Record<string, string> = {};
  const ignored: string[] = [];
  for (const key of ORIGINAL_QUESTION_FILTER_KEYS) {
    const raw = query[key];
    if (raw === undefined) continue;
    const value = Array.isArray(raw) ? raw[0] : raw;
    if (
      typeof value === "string" &&
      !Array.isArray(raw) &&
      allowed(key).includes(value)
    )
      filters[key] = value;
    else ignored.push(key);
  }
  let page = 1;
  const rawPage = query.page;
  if (rawPage !== undefined) {
    const value = Array.isArray(rawPage) ? undefined : rawPage;
    const parsed =
      value && /^[1-9]\d{0,3}$/.test(value) ? Number(value) : Number.NaN;
    if (Number.isSafeInteger(parsed) && parsed <= ORIGINAL_QUESTION_MAX_PAGE)
      page = parsed;
    else ignored.push("page");
  }
  return { filters: filters as OriginalQuestionFilters, page, ignored };
}

export function hasOriginalQuestionFilters(filters: OriginalQuestionFilters) {
  return ORIGINAL_QUESTION_FILTER_KEYS.some((key) => filters[key]);
}

/** Locale-less index path with the given filters and page, in a fixed order. */
export function originalQuestionIndexPath(
  filters: OriginalQuestionFilters = {},
  page = 1,
): string {
  const query = new URLSearchParams();
  for (const key of ORIGINAL_QUESTION_FILTER_KEYS) {
    const value = filters[key];
    if (value) query.set(key, value);
  }
  if (page > 1) query.set("page", String(page));
  const search = query.toString();
  return search
    ? `${ORIGINAL_QUESTION_INDEX_PATH}?${search}`
    : ORIGINAL_QUESTION_INDEX_PATH;
}

/** Locale-less detail path. */
export function originalQuestionPath(slug: string): string {
  return `${ORIGINAL_QUESTION_INDEX_PATH}/${slug}`;
}
