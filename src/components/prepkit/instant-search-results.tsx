"use client";

import { QueryProviders } from "@/components/query-providers";
import { CATEGORY_REGISTRY } from "@/lib/prepkit/registries";
import { listingTypeKeyInPrepkit } from "@/lib/prepkit/taxonomy-labels";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";
import { useTranslations } from "next-intl";
import { useEffect } from "react";

/** The id of one suggestion; the combobox points at it while active. */
export function instantOptionId(listboxId: string, index: number): string {
  return `${listboxId}-option-${index}`;
}

export type InstantSearchResultsProps = {
  query: string;
  /** Listbox id the search field's `aria-controls` names. */
  listboxId?: string;
  /** Highlighted suggestion (ArrowUp/ArrowDown), -1 for none. */
  activeIndex?: number;
  /** Reports how many suggestions are listed, so the field can move. */
  onOptions?: (count: number) => void;
};

function Suggestions({
  query,
  listboxId = "pk-instant-listbox",
  activeIndex = -1,
  onOptions,
}: InstantSearchResultsProps) {
  const t = useTranslations("prepkit.search");
  const p = useTranslations("prepkit");
  const boundary = useTranslations("prepkit.shell.boundary");
  const listingText = useTranslations("prepkit.ui.listing");
  const directoryText = useTranslations("prepkit.directory");
  const result = trpc.listings.search.useQuery(
    { query, limit: 5 },
    { retry: false, refetchOnWindowFocus: false },
  );
  const items = result.data?.items ?? [];
  const count = result.isError ? 0 : items.length;
  useEffect(() => {
    onOptions?.(count);
  }, [count, onOptions]);
  const category = (id: string | undefined) => {
    const entry = CATEGORY_REGISTRY.find((item) => item.id === id);
    return entry ? p(entry.nameKey.replace(/^prepkit\./, "")) : null;
  };
  return (
    <section
      aria-label={t("resultsHeading")}
      className="mt-3 rounded-pk border border-pk-line p-2 sm:p-3"
      aria-busy={result.isFetching}
    >
      {result.isError ? (
        <div className="p-2">
          <p role="status">{t("errorTitle")}</p>
          <button
            type="button"
            className="inline-flex min-h-11 min-w-11 items-center underline"
            onClick={() => void result.refetch()}
          >
            {t("retry")}
          </button>
        </div>
      ) : result.data ? (
        <>
          <p role="status" className="px-2 pb-1 text-sm text-pk-ink-muted">
            {t("resultCount", { count: result.data.total })}
          </p>
          {items.length ? (
            // Prompt 62 P1-27: a listbox the search field controls. Focus
            // stays in the field; ArrowUp/ArrowDown move the active option
            // (aria-activedescendant) and Enter opens it. Each option is
            // the link itself, so a pointer still just clicks it.
            // biome-ignore lint/a11y/useFocusableInteractive: focus stays in the combobox (aria-activedescendant).
            <div
              id={listboxId}
              role="listbox"
              aria-label={t("resultsHeading")}
              className="flex flex-col"
            >
              {items.map((item, index) => {
                const active = index === activeIndex;
                const meta = [
                  p(listingTypeKeyInPrepkit(item.type)),
                  category(item.categories?.[0]),
                ].filter(Boolean);
                return (
                  <a
                    key={item.id}
                    id={instantOptionId(listboxId, index)}
                    role="option"
                    aria-selected={active}
                    tabIndex={-1}
                    href={item.url}
                    rel={
                      item.sponsored
                        ? "sponsored noopener noreferrer"
                        : "noopener noreferrer"
                    }
                    data-pk-active={active || undefined}
                    className={cn(
                      "flex min-h-11 flex-col justify-center gap-0.5 rounded-pk px-2 py-1.5 text-sm text-pk-ink hover:bg-pk-sunken",
                      active && "bg-pk-accent-soft text-pk-accent-text",
                    )}
                  >
                    <span dir="auto" className="font-medium underline-offset-4">
                      {item.title}
                      {item.featured ? ` · ${directoryText("featured")}` : ""}
                      {item.sponsored ? ` · ${listingText("sponsored")}` : ""}
                    </span>
                    <span
                      className="text-xs text-pk-ink-muted"
                      data-pk-option-meta
                    >
                      {meta.join(" · ")}
                    </span>
                    {item.sponsored && item.disclosure ? (
                      <span className="text-xs text-pk-ink-muted">
                        {listingText("disclosure")}: {item.disclosure}
                      </span>
                    ) : null}
                  </a>
                );
              })}
            </div>
          ) : null}
        </>
      ) : (
        <p role="status" className="p-2">
          {boundary("loading")}
        </p>
      )}
    </section>
  );
}

export default function InstantSearchResults(props: InstantSearchResultsProps) {
  return (
    <QueryProviders>
      <Suggestions {...props} />
    </QueryProviders>
  );
}
