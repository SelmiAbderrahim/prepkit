import { getTranslations } from "next-intl/server";

import type { Locale } from "@/lib/i18n/config";
import { prefixLocale } from "@/lib/i18n/config";
import {
  PREPKIT_PATHS,
  SEARCH_FILTER_KEYS,
  type SearchFilterKey,
  type SearchParamsInput,
  facetValuesOf,
  searchHref,
} from "@/lib/prepkit/navigation";
import { CATEGORY_REGISTRY, TOPIC_IDS } from "@/lib/prepkit/registries";
import { registryMessageKey } from "@/lib/prepkit/shell";
import { FacetRailForm, type FacetRailModel } from "./facet-rail-form";

export type FacetRow = { facet: string; value: string; count: number };

const REGISTRY_GROUP: Partial<Record<SearchFilterKey, string>> = {
  type: "listingTypes",
  topic: "topics",
  role: "roles",
  difficulty: "difficultyLevels",
  language: "languages",
};

/** Rows shown before a group's "Show more" disclosure. */
const VISIBLE_ROWS = 5;

type Translator = (
  key: string,
  values?: Record<string, string | number>,
) => string;

/** Localized label for one facet value from the taxonomy registries. */
export function facetValueLabel(
  t: Translator,
  facet: SearchFilterKey,
  value: string,
): string {
  // Prompt 64 P1-8: a topic value may be a category id (one parameter).
  const category = CATEGORY_REGISTRY.find((item) => item.id === value);
  if (
    category &&
    (facet === "category" ||
      (facet === "topic" && !(TOPIC_IDS as readonly string[]).includes(value)))
  )
    return t(`registries.${registryMessageKey(category.nameKey)}`);
  if (facet === "price") {
    return ["free", "freemium", "paid", "unknown"].includes(value)
      ? t(`ui.listing.price.${value}`)
      : value;
  }
  const group = REGISTRY_GROUP[facet];
  return group ? t(`registries.${group}.${value}`) : value;
}

/**
 * The current `/search` URL with a different set of fully shown groups.
 * `more` is the rail's own parameter; other links never carry it.
 */
export function facetGroupHref(
  locale: Locale,
  current: SearchParamsInput,
  expanded: readonly string[],
): string {
  const base = searchHref(locale, current);
  const more = [...new Set(expanded)]
    .filter((key) => isFilterKey(key))
    .sort()
    .map((key) => `more=${key}`)
    .join("&");
  if (!more) return base;
  return `${base}${base.includes("?") ? "&" : "?"}${more}`;
}

function isFilterKey(value: string): value is SearchFilterKey {
  return (SEARCH_FILTER_KEYS as readonly string[]).includes(value);
}

export type FacetGroup = {
  key: SearchFilterKey;
  rows: FacetRow[];
  selected: string[];
};

/**
 * Prompt 62 P1-26/P1-23: the facet groups worth showing. Selected values
 * always show (checked, count 0 when nothing matches) so they stay
 * removable. Otherwise an "unknown" value is not offered as a choice, and
 * a group is hidden when it cannot narrow the results: no known value, or
 * one value that every result shares (every result "Free").
 */
export function visibleFacetGroups(
  current: SearchParamsInput,
  facets: FacetRow[],
  /** Matching results; a group's only value at this count narrows nothing. */
  total: number,
): FacetGroup[] {
  // Prompt 64 P1-8: `category` is folded into `topic` on /search.
  return SEARCH_FILTER_KEYS.filter((key) => key !== "category")
    .map((key) => {
      const selected = facetValuesOf(current, key);
      const rows = facets.filter(
        (row) =>
          row.facet === key &&
          isFilterKey(row.facet) &&
          row.count > 0 &&
          (row.value !== "unknown" || selected.includes(row.value)),
      );
      // A selected value with no remaining matches still shows (checked).
      for (const value of selected)
        if (!rows.some((row) => row.value === value))
          rows.push({ facet: key, value, count: 0 });
      rows.sort(
        (a, b) =>
          Number(selected.includes(b.value)) -
            Number(selected.includes(a.value)) ||
          b.count - a.count ||
          a.value.localeCompare(b.value),
      );
      return { key, rows, selected };
    })
    .filter(
      (group) =>
        group.selected.length > 0 ||
        group.rows.length > 1 ||
        (group.rows.length === 1 && (group.rows[0]?.count ?? 0) < total),
    );
}

/**
 * Prompt 61 P3.8: facet filters as checkbox groups in one GET form, so they
 * work before hydration and every state is a shareable, `nofollow` URL.
 * Values in a group are ORed; groups are ANDed. Counts are self-excluding:
 * each group counts its values with every other group applied, so more
 * choices in a group stay visible. Changing a box submits the form after a
 * short debounce (the client leaf); without JavaScript, Apply submits it.
 * Submitting drops the page, so results restart at page 1.
 */
export async function FacetFilterRail({
  locale,
  current,
  facets,
  total,
  idPrefix,
  className,
  expanded = [],
}: {
  locale: Locale;
  current: SearchParamsInput;
  /** Self-excluding counts (`facetCounts`) from the search result. */
  facets: FacetRow[];
  /** Matching results (the search total). */
  total: number;
  /** Unique per rendered rail. */
  idPrefix: string;
  className?: string;
  /**
   * Prompt 70 P1-1: groups shown in full (`?more=<group>`). Every other
   * group renders its selected values and top rows; the rest load with a
   * plain link, so they stay reachable without JavaScript.
   */
  expanded?: readonly string[];
}) {
  const t = (await getTranslations({
    locale,
    namespace: "prepkit",
  })) as unknown as Translator;
  const groups = visibleFacetGroups(current, facets, total);
  if (!groups.length) return null;
  const number = new Intl.NumberFormat(locale);
  const model: FacetRailModel = {
    formId: `${idPrefix}-facets`,
    action: prefixLocale(PREPKIT_PATHS.search, locale),
    label: t("ui.filters.title"),
    ...(current.q ? { q: current.q } : {}),
    ...(current.sort && current.sort !== "relevance"
      ? { sort: current.sort }
      : {}),
    applyLabel: t("search.facetsApply"),
    updatingLabel: t("search.facetsUpdating"),
    groups: groups.map((group) => {
      const isExpanded = expanded.includes(group.key);
      const shown = isExpanded
        ? group.rows
        : group.rows.slice(0, Math.max(VISIBLE_ROWS, group.selected.length));
      const hidden = group.rows.length - shown.length;
      const legendId = `${idPrefix}-${group.key}-legend`;
      const toggle = facetGroupHref(
        locale,
        current,
        isExpanded
          ? expanded.filter((key) => key !== group.key)
          : [...expanded, group.key],
      );
      return {
        key: group.key,
        legendId,
        title: t(`ui.filters.groups.${group.key}`),
        rows: shown.map((row) => ({
          id: `${idPrefix}-${group.key}-${row.value}`,
          value: row.value,
          label: facetValueLabel(t, group.key, row.value),
          checked: group.selected.includes(row.value),
          figure: number.format(row.count),
          countLabel: t("ui.filters.countLabel", { count: row.count }),
        })),
        more:
          hidden > 0 || isExpanded
            ? {
                href: `${toggle}#${legendId}`,
                label: isExpanded
                  ? t("search.showLess")
                  : t("search.showMore", { count: hidden }),
              }
            : null,
      };
    }),
  };
  return <FacetRailForm model={model} className={className} />;
}
