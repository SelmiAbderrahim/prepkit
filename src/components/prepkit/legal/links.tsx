import { type Locale, prefixLocale } from "@/lib/i18n/config";
import {
  LEGAL_PAGES,
  type LegalSlug,
  legalPath,
  legalSlugs,
} from "@/lib/prepkit/legal";
import { getTranslations } from "next-intl/server";

export async function LegalLinks({
  locale,
  slugs,
  notice,
  query,
}: {
  locale: Locale;
  slugs: readonly LegalSlug[];
  notice?: "submission" | "practice";
  /** Query string per page, e.g. a takedown request prefilled for one item. */
  query?: Partial<Record<LegalSlug, string>>;
}) {
  const t = await getTranslations({ locale, namespace: "prepkit.legal" });
  return (
    <div className="space-y-2 text-sm" data-legal-placement={notice ?? "links"}>
      {notice ? <p>{t(`ui.${notice}`)}</p> : null}
      <ul className="flex flex-wrap gap-x-5 gap-y-1">
        {slugs.map((slug) => (
          <li key={slug}>
            <a
              className="inline-flex min-h-11 min-w-11 items-center underline underline-offset-4"
              href={`${prefixLocale(legalPath(slug), locale)}${query?.[slug] ? `?${query[slug]}` : ""}`}
            >
              {t(`pages.${slug}.title`)}
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}

export async function LegalFooterGroups({ locale }: { locale: Locale }) {
  const t = await getTranslations({ locale, namespace: "prepkit.legal" });
  return (
    <nav
      aria-label={t("ui.allPolicies")}
      className="pk-root grid gap-6 py-6 text-pk-ink sm:grid-cols-3"
      data-legal-footer
    >
      {(["legal", "trust", "openSource"] as const).map((group) => (
        <section key={group}>
          <h2 className="font-semibold">{t(`ui.${group}`)}</h2>
          <ul>
            {legalSlugs
              .filter((slug) => LEGAL_PAGES[slug] === group)
              .map((slug) => (
                <li key={slug}>
                  <a
                    className="inline-flex min-h-11 min-w-11 items-center text-sm underline-offset-4 hover:underline"
                    href={prefixLocale(legalPath(slug), locale)}
                  >
                    {t(`pages.${slug}.title`)}
                  </a>
                </li>
              ))}
          </ul>
        </section>
      ))}
    </nav>
  );
}
