import { getTranslations } from "next-intl/server";
import Link from "next/link";

import { type Locale, prefixLocale } from "@/lib/i18n/config";
import { directoryPath } from "@/lib/prepkit/directory-pages";
import { directoryIndex } from "@/server/prepkit/directory-pages";

/**
 * 3x prompt 14: contextual links from a listing or question detail page to
 * the approved, guard-passing directory pages that select it. The relation is
 * the page's reviewed selection, never a guessed topic match.
 */
export async function DirectoryBacklinks({
  locale,
  kind,
  slug,
}: {
  locale: Locale;
  kind: "listing" | "question";
  slug: string;
}) {
  const pages = (await directoryIndex()).filter((page) =>
    kind === "listing"
      ? page.listings.some((item) => item.slug === slug)
      : page.questions.some((item) => item.slug === slug),
  );
  if (!pages.length) return null;
  const t = await getTranslations({ locale, namespace: "prepkit.directory" });
  return (
    <nav aria-label={t("featuredIn")} className="space-y-2">
      <h2 className="text-lg font-semibold">{t("featuredIn")}</h2>
      <ul className="space-y-1">
        {pages.slice(0, 8).map((page) => (
          <li key={`${page.family}:${page.slug}`}>
            <Link
              prefetch={false}
              className="inline-flex min-h-11 min-w-11 items-center underline"
              href={prefixLocale(directoryPath(page.family, page.slug), locale)}
            >
              {page.editorial.copies[locale]?.title ?? page.slug}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
