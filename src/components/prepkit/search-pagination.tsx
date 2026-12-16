import type { Locale } from "@/lib/i18n/config";
import { type SearchParamsInput, searchHref } from "@/lib/prepkit/navigation";
import { cn } from "@/lib/utils";

/** Page numbers around the current page, with gaps marked `null`. */
export function pageWindow(page: number, count: number): (number | null)[] {
  const pages = new Set<number>([1, count, page - 1, page, page + 1]);
  const sorted = [...pages]
    .filter((item) => item >= 1 && item <= count)
    .sort((a, b) => a - b);
  const out: (number | null)[] = [];
  for (const [index, item] of sorted.entries()) {
    const previous = sorted[index - 1];
    if (previous !== undefined && item - previous > 1) out.push(null);
    out.push(item);
  }
  return out;
}

const linkClass =
  "inline-flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-pk border px-3 text-sm";

/**
 * Prompt 61 P3.6/P3.7: numbered pages plus Previous/Next as plain links
 * (document navigation keeps back/forward exact). Prompt 70 P1-4: links
 * carry only the page number, so the same page has the same URL whenever
 * it is rendered.
 */
export function SearchPagination({
  locale,
  current,
  page,
  pageCount,
  labels,
}: {
  locale: Locale;
  current: SearchParamsInput;
  page: number;
  pageCount: number;
  labels: {
    nav: string;
    previous: string;
    next: string;
    page: (page: number) => string;
  };
}) {
  if (pageCount <= 1) return null;
  const href = (target: number) =>
    searchHref(locale, { ...current, page: target });
  return (
    <nav aria-label={labels.nav}>
      <ul className="flex flex-wrap items-center gap-2">
        <li>
          {page > 1 ? (
            <a
              rel="nofollow prev"
              href={href(page - 1)}
              className={cn(linkClass, "border-pk-line-strong")}
            >
              <span
                aria-hidden
                className="pk-icon pk-icon-chevron-left size-4 rtl:rotate-180"
              />
              {labels.previous}
            </a>
          ) : null}
        </li>
        {pageWindow(Math.min(page, pageCount), pageCount).map((item, index) =>
          item === null ? (
            <li
              // biome-ignore lint/suspicious/noArrayIndexKey: gaps have no id
              key={`gap-${index}`}
              aria-hidden
              className="px-1 text-pk-ink-muted"
            >
              …
            </li>
          ) : (
            <li key={item}>
              <a
                rel="nofollow"
                href={href(item)}
                aria-label={labels.page(item)}
                aria-current={item === page ? "page" : undefined}
                className={cn(
                  linkClass,
                  item === page
                    ? "border-pk-accent bg-pk-accent-soft font-semibold text-pk-accent-text"
                    : "border-pk-line",
                )}
              >
                {new Intl.NumberFormat(locale).format(item)}
              </a>
            </li>
          ),
        )}
        <li>
          {page < pageCount ? (
            <a
              rel="nofollow next"
              href={href(page + 1)}
              className={cn(linkClass, "border-pk-line-strong")}
            >
              {labels.next}
              <span
                aria-hidden
                className="pk-icon pk-icon-chevron-right size-4 rtl:rotate-180"
              />
            </a>
          ) : null}
        </li>
      </ul>
    </nav>
  );
}
