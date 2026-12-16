import Link from "next/link";

import { JsonLd } from "@/components/seo/json-ld";
import { breadcrumbJsonLd } from "@/lib/seo/jsonld";
import { cn } from "@/lib/utils";

export type BreadcrumbItem = {
  name: string;
  /** Locale-prefixed path. The last item is the current page. */
  url: string;
  /** Source-language names (imported titles) keep their own `lang`. */
  lang?: string;
};

/**
 * Prompt 62 SF.8: the one breadcrumb trail. Each step is a 44px tall
 * target with tight padding, separated by a chevron that is decorative and
 * mirrors in RTL. The last step is the current page (`aria-current`), not a
 * link, and wraps to at most two lines. `label` names the landmark
 * (`prepkit.ui.breadcrumb.label` or an existing page key).
 *
 * `jsonLd` also emits the matching BreadcrumbList from `breadcrumbJsonLd`,
 * so the visible trail and the structured data come from the same items.
 * Pages that already emit their own breadcrumb JSON-LD leave it off.
 */
export function Breadcrumb({
  label,
  items,
  jsonLd = false,
  className,
}: {
  label: string;
  items: BreadcrumbItem[];
  jsonLd?: boolean;
  className?: string;
}) {
  if (items.length === 0) return null;
  const last = items.length - 1;
  return (
    <>
      {jsonLd ? (
        <JsonLd
          data={breadcrumbJsonLd(items.map(({ name, url }) => ({ name, url })))}
        />
      ) : null}
      <nav aria-label={label} className={cn("min-w-0 text-sm", className)}>
        <ol className="flex min-w-0 flex-wrap items-center gap-x-0.5">
          {items.map((item, index) => (
            <li
              key={`${index}:${item.url}`}
              className="flex min-w-0 items-center gap-x-0.5"
            >
              {index < last ? (
                <>
                  <Link
                    prefetch={false}
                    href={item.url}
                    lang={item.lang}
                    dir={item.lang ? "auto" : undefined}
                    className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-pk-sm px-1.5 text-pk-ink-muted underline underline-offset-4 transition-colors duration-150 hover:text-pk-ink motion-reduce:transition-none"
                  >
                    {item.name}
                  </Link>
                  {/* Prompt 70 P1-1: a CSS icon instead of SVG markup. */}
                  <span
                    aria-hidden
                    data-breadcrumb-separator=""
                    className="pk-icon pk-icon-chevron-right size-4 text-pk-ink-muted rtl:rotate-180"
                  />
                </>
              ) : (
                <span
                  aria-current="page"
                  lang={item.lang}
                  dir={item.lang ? "auto" : undefined}
                  className="line-clamp-2 min-w-0 break-words px-1.5 py-3 font-medium text-pk-ink"
                >
                  {item.name}
                </span>
              )}
            </li>
          ))}
        </ol>
      </nav>
    </>
  );
}
