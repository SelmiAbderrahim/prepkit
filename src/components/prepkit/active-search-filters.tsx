import type { Locale } from "@/lib/i18n/config";
import {
  SEARCH_FILTER_KEYS,
  type SearchParamsInput,
  facetValuesOf,
  searchHref,
  toggleFacetValue,
} from "@/lib/prepkit/navigation";
import { X } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { facetValueLabel } from "./facet-filter-rail";

/** One removable chip per selected value, plus Clear all (prompt 61 P3.8). */
export async function ActiveSearchFilters({
  locale,
  current,
}: { locale: Locale; current: SearchParamsInput }) {
  const t = await getTranslations({ locale, namespace: "prepkit" });
  const active = SEARCH_FILTER_KEYS.flatMap((key) =>
    facetValuesOf(current, key).map((value) => ({ key, value })),
  );
  if (!active.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <ul aria-label={t("ui.filters.active")} className="flex flex-wrap gap-2">
        {active.map(({ key, value }) => {
          const label = facetValueLabel(
            t as unknown as Parameters<typeof facetValueLabel>[0],
            key,
            value,
          );
          return (
            <li key={`${key}-${value}`}>
              <a
                rel="nofollow"
                href={searchHref(locale, toggleFacetValue(current, key, value))}
                aria-label={t("ui.filters.remove", { label })}
                className="inline-flex min-h-11 items-center gap-2 rounded-full border border-pk-accent/30 bg-pk-accent-soft px-3 text-sm text-pk-accent-text motion-safe:transition-colors hover:bg-pk-sunken"
              >
                {label}
                <X aria-hidden className="size-3.5" />
              </a>
            </li>
          );
        })}
      </ul>
      <a
        rel="nofollow"
        href={searchHref(locale, { q: current.q, sort: current.sort })}
        className="inline-flex min-h-11 items-center px-2 text-sm font-medium text-pk-accent-text underline underline-offset-4"
      >
        {t("ui.filters.clear")}
      </a>
    </div>
  );
}
