import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { GrowthBoundary } from "@/components/prepkit/growth/growth-boundary";
import { NewsletterConfirm } from "@/components/prepkit/growth/newsletter-confirm";
import { parseLocale } from "@/lib/i18n/config";
import { prepkitMetadata } from "@/lib/prepkit/metadata";

type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const locale = parseLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({
    locale,
    namespace: "prepkit.growth.confirm",
  });
  return prepkitMetadata({
    locale,
    path: "/newsletter/confirm",
    title: t("metaTitle"),
    description: t("metaTitle"),
    visibility: "private",
    noReferrer: true,
  });
}

/**
 * Double opt-in confirmation. The token stays in the URL fragment and the
 * page asks for one button press, so link scanners cannot confirm.
 */
export default async function NewsletterConfirmPage({ params }: Props) {
  const locale = parseLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({
    locale,
    namespace: "prepkit.growth.confirm",
  });
  return (
    <main
      id="main-content"
      tabIndex={-1}
      className="mx-auto w-full max-w-pk-prose space-y-6 px-4 py-8 outline-none sm:px-6"
    >
      <h1 className="text-2xl font-semibold tracking-tight">{t("title")}</h1>
      <GrowthBoundary locale={locale} namespaces={["confirm"]}>
        <NewsletterConfirm locale={locale} />
      </GrowthBoundary>
    </main>
  );
}
