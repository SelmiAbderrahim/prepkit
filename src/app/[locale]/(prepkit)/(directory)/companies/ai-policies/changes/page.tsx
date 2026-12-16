import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";

import { CompanyChangeHistory } from "@/components/prepkit/company-changes/change-history";
import { StatePanel } from "@/components/prepkit/state-panel";
import { JsonLd } from "@/components/seo/json-ld";
import { type Locale, parseLocale, prefixLocale } from "@/lib/i18n/config";
import { isFeatureOn } from "@/lib/prepkit/features";
import { prepkitMetadata } from "@/lib/prepkit/metadata";
import { PREPKIT_PATHS } from "@/lib/prepkit/navigation";
import { breadcrumbJsonLd } from "@/lib/seo/jsonld";
import { db } from "@/server/db/client";
import { recentCompanyChanges } from "@/server/prepkit/company-changes";

/**
 * Prompt 67 C.5: site-wide recent AI-policy changes, free and public. The
 * page is `noindex` and out of the sitemap until it has published entries.
 */
export const revalidate = 60;
const PATH = `${PREPKIT_PATHS.companyPolicies}/changes`;
type Props = { params: Promise<{ locale: string }> };

async function load() {
  return recentCompanyChanges(db, 200).catch(() => null);
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const locale = parseLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({
    locale,
    namespace: "prepkit.companyChanges.page",
  });
  const changes = isFeatureOn("changeAlerts") ? await load() : null;
  const metadata = prepkitMetadata({
    locale,
    path: PATH,
    title: t("metaTitle"),
    description: t("metaDescription"),
    visibility: changes?.length ? "public" : "utility",
  });
  return {
    ...metadata,
    alternates: {
      ...metadata.alternates,
      types: {
        "application/atom+xml": prefixLocale(`${PATH}/feed.xml`, locale),
      },
    },
  };
}

export default async function CompanyChangesPage({ params }: Props) {
  const locale: Locale = parseLocale((await params).locale);
  setRequestLocale(locale);
  if (!isFeatureOn("changeAlerts")) notFound();
  const t = await getTranslations({
    locale,
    namespace: "prepkit.companyChanges.page",
  });
  const changes = await load();
  return (
    <main
      id="main-content"
      tabIndex={-1}
      className="mx-auto w-full max-w-pk-content flex-1 space-y-6 px-4 py-8 outline-none sm:px-6"
    >
      <JsonLd
        data={breadcrumbJsonLd([
          { name: "PrepKit", url: prefixLocale("/", locale) },
          {
            name: t("policies"),
            url: prefixLocale(PREPKIT_PATHS.companyPolicies, locale),
          },
          { name: t("heading"), url: prefixLocale(PATH, locale) },
        ])}
      />
      <header className="max-w-pk-prose space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight text-pk-ink">
          {t("heading")}
        </h1>
        <p className="text-pk-ink-muted">{t("intro")}</p>
        <p className="text-sm">
          <a
            href={prefixLocale(`${PATH}/feed.xml`, locale)}
            className="inline-flex min-h-11 items-center font-medium text-pk-accent-text underline underline-offset-4"
          >
            {t("feed")}
          </a>
          {" · "}
          <a
            href={prefixLocale(PREPKIT_PATHS.companyPolicies, locale)}
            className="inline-flex min-h-11 items-center font-medium text-pk-accent-text underline underline-offset-4"
          >
            {t("policies")}
          </a>
        </p>
      </header>
      {changes === null ? (
        <StatePanel kind="error" title={t("errorTitle")} />
      ) : changes.length === 0 ? (
        <StatePanel
          kind="empty"
          title={t("emptyTitle")}
          body={t("emptyBody")}
        />
      ) : (
        <section aria-labelledby="pk-changes-list" className="max-w-pk-prose">
          <h2 id="pk-changes-list" className="sr-only">
            {t("listHeading")}
          </h2>
          <CompanyChangeHistory locale={locale} changes={changes} showCompany />
        </section>
      )}
    </main>
  );
}
