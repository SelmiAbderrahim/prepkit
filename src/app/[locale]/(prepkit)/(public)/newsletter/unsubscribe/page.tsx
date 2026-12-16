import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { GrowthBoundary } from "@/components/prepkit/growth/growth-boundary";
import { NewsletterPreferences } from "@/components/prepkit/growth/newsletter-preferences";
import { parseLocale } from "@/lib/i18n/config";
import { prepkitMetadata } from "@/lib/prepkit/metadata";

type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const locale = parseLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({
    locale,
    namespace: "prepkit.growth.unsubscribe",
  });
  return prepkitMetadata({
    locale,
    path: "/newsletter/unsubscribe",
    title: t("metaTitle"),
    description: t("metaTitle"),
    visibility: "private",
    noReferrer: true,
  });
}

/**
 * The email footer's unsubscribe link. One visit unsubscribes; RFC 8058
 * one-click POSTs from mail providers go to
 * `/api/prepkit/newsletter/unsubscribe`.
 */
export default async function NewsletterUnsubscribePage({ params }: Props) {
  const locale = parseLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({
    locale,
    namespace: "prepkit.growth.unsubscribe",
  });
  return (
    <main
      id="main-content"
      tabIndex={-1}
      className="mx-auto w-full max-w-pk-prose space-y-6 px-4 py-8 outline-none sm:px-6"
    >
      <h1 className="text-2xl font-semibold tracking-tight">{t("title")}</h1>
      <GrowthBoundary
        locale={locale}
        namespaces={["preferences", "unsubscribe"]}
      >
        <NewsletterPreferences locale={locale} autoUnsubscribe />
      </GrowthBoundary>
    </main>
  );
}
