import { LoaderCircle, Search } from "lucide-react";
import { getTranslations } from "next-intl/server";

import { type Locale, prefixLocale } from "@/lib/i18n/config";
import {
  PREPKIT_PATHS,
  SEARCH_QUERY_MAX_LENGTH,
  type SearchFilterKey,
} from "@/lib/prepkit/shell";
import { cn } from "@/lib/utils";

import { pkButtonVariants } from "./button";
import { pkControlClass } from "./field";
import { SearchClear } from "./search-clear";

/** The same search without its query: the no-JavaScript clear link. */
function clearedHref(
  locale: Locale,
  keep: Partial<Record<string, string | readonly string[]>>,
): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(keep))
    for (const item of typeof value === "string" ? [value] : (value ?? []))
      if (item) params.append(key, item);
  const query = params.toString();
  const path = prefixLocale(PREPKIT_PATHS.search, locale);
  return query ? `${path}?${query}` : path;
}

/**
 * Search-first entry point. A plain GET form, so search works before
 * hydration and without JavaScript; `keep` carries active filters forward
 * so a new query never silently drops them.
 */
export async function SearchBar({
  locale,
  id,
  defaultValue = "",
  keep = {},
  size = "md",
  label,
  required = false,
  className,
}: {
  locale: Locale;
  /** Unique per page; several search bars may render at once. */
  id: string;
  defaultValue?: string;
  /** Active filters, plus the directory entity kind (prompt 61). */
  keep?: Partial<
    Record<SearchFilterKey | "kind" | "sort", string | readonly string[]>
  >;
  size?: "md" | "lg";
  /** Distinct accessible name when a page shows a second search form. */
  label?: string;
  /**
   * Block an empty submit with native validation (works before hydration).
   * The landing hero sets it: an empty query there is never a search.
   */
  required?: boolean;
  className?: string;
}) {
  const t = await getTranslations({ locale, namespace: "prepkit.ui.search" });
  const name = label ?? t("label");
  const inputId = `${id}-q`;
  return (
    <form
      role="search"
      aria-label={name}
      action={prefixLocale(PREPKIT_PATHS.search, locale)}
      method="get"
      className={cn("flex w-full items-stretch gap-2", className)}
    >
      <label htmlFor={inputId} className="sr-only">
        {name}
      </label>
      <div className="relative min-w-0 flex-1">
        <Search
          aria-hidden
          className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-pk-ink-muted"
        />
        <input
          id={inputId}
          name="q"
          type="search"
          inputMode="search"
          enterKeyHint="search"
          autoComplete="off"
          maxLength={SEARCH_QUERY_MAX_LENGTH}
          required={required || undefined}
          defaultValue={defaultValue}
          placeholder={t("placeholder")}
          className={cn(
            pkControlClass,
            // The app's own clear button replaces the native cancel mark.
            "ps-9 pe-11 [&::-webkit-search-cancel-button]:appearance-none",
            size === "lg" ? "min-h-12" : "text-sm",
          )}
        />
        <SearchClear
          inputId={inputId}
          href={clearedHref(locale, keep)}
          label={t("clear")}
          initiallyVisible={defaultValue.length > 0}
        />
      </div>
      {Object.entries(keep).flatMap(([key, value]) =>
        (typeof value === "string" ? [value] : (value ?? []))
          .filter(Boolean)
          .map((item) => (
            <input
              key={`${key}-${item}`}
              type="hidden"
              name={key}
              value={item}
            />
          )),
      )}
      <button
        type="submit"
        className={cn(
          pkButtonVariants({ variant: "primary" }),
          "shrink-0",
          size === "lg" && "min-h-12",
        )}
      >
        {/* Shown while an `InstantSearch` wrapper reports a navigation in
            flight (aria-busy on the `pk-search` group). */}
        <LoaderCircle
          aria-hidden
          className="hidden size-4 animate-spin group-aria-[busy=true]/pk-search:block"
        />
        <Search
          aria-hidden
          className="size-4 group-aria-[busy=true]/pk-search:hidden sm:hidden"
        />
        <span className="max-sm:sr-only">{t("submit")}</span>
      </button>
    </form>
  );
}
