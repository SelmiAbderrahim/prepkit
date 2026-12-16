"use client";

import { pkControlClass } from "@/components/prepkit/field";
import type { Locale } from "@/lib/i18n/config";
import {
  SEARCH_FILTER_KEYS,
  SEARCH_SORTS,
  type SearchParamsInput,
  type SearchSortId,
  facetValuesOf,
  searchHref,
} from "@/lib/prepkit/navigation";
import { cn } from "@/lib/utils";
import { useEffect, useRef } from "react";

import { markSearchAnnouncement } from "./facet-form-enhancer";
import { startRouteProgress } from "./route-progress";

/**
 * Prompt 61 P3.6: URL-synced sort. A GET form works without JavaScript;
 * with it, a change loads the sorted first page as a document navigation
 * (same-route client navigation can stall in Next 15.5, see P2-D1).
 */
export function SearchSort({
  locale,
  current,
  labels,
  disabledReason,
  unavailable,
}: {
  locale: Locale;
  current: SearchParamsInput;
  labels: Record<SearchSortId, string> & { label: string; apply: string };
  /** Shown instead of the control when the entity kind cannot be sorted. */
  disabledReason?: string;
  /**
   * Prompt 70 P2-6: sorts that cannot order these results (no result has a
   * difficulty), disabled with a visible reason linked to the control.
   */
  unavailable?: { sorts: readonly SearchSortId[]; reason: string };
}) {
  const value = current.sort ?? "relevance";
  const select = useRef<HTMLSelectElement>(null);
  const go = (sort: string) => {
    markSearchAnnouncement();
    startRouteProgress();
    window.location.assign(
      searchHref(locale, {
        ...current,
        sort,
        page: undefined,
      }),
    );
  };
  // P0-4: a sort picked before hydration is applied once hydrated.
  // biome-ignore lint/correctness/useExhaustiveDependencies: mount only.
  useEffect(() => {
    const picked = select.current?.value;
    if (picked && picked !== value) go(picked);
  }, []);
  return (
    <form
      action={searchHref(locale, {})}
      method="get"
      className="flex items-center gap-2"
    >
      {current.q ? <input type="hidden" name="q" value={current.q} /> : null}
      {SEARCH_FILTER_KEYS.flatMap((key) =>
        facetValuesOf(current, key).map((item) => (
          <input key={`${key}-${item}`} type="hidden" name={key} value={item} />
        )),
      )}
      <label htmlFor="pk-search-sort" className="text-sm text-pk-ink-muted">
        {labels.label}
      </label>
      <select
        id="pk-search-sort"
        name="sort"
        defaultValue={value}
        disabled={Boolean(disabledReason)}
        aria-describedby={
          disabledReason || unavailable ? "pk-search-sort-note" : undefined
        }
        ref={select}
        onChange={(event) => go(event.target.value)}
        className={cn(pkControlClass, "w-auto text-sm")}
      >
        {SEARCH_SORTS.map((sort) => (
          <option
            key={sort}
            value={sort}
            disabled={
              sort !== value && Boolean(unavailable?.sorts.includes(sort))
            }
          >
            {labels[sort]}
          </option>
        ))}
      </select>
      {disabledReason || unavailable ? (
        <span id="pk-search-sort-note" className="text-sm text-pk-ink-muted">
          {disabledReason ?? unavailable?.reason}
        </span>
      ) : null}
      <noscript>
        <button
          type="submit"
          className="min-h-11 px-3 text-sm text-pk-accent-text"
        >
          {labels.apply}
        </button>
      </noscript>
    </form>
  );
}
