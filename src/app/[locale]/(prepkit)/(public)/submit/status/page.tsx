import { LegalLinks } from "@/components/prepkit/legal/links";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { GrowthBoundary } from "@/components/prepkit/growth/growth-boundary";
import { SubmissionStatusView } from "@/components/prepkit/growth/submission-status";
import { parseLocale } from "@/lib/i18n/config";
import { prepkitMetadata } from "@/lib/prepkit/metadata";
import { siteConfig } from "@/lib/seo/site";

type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const locale = parseLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({
    locale,
    namespace: "prepkit.growth.status",
  });
  return prepkitMetadata({
    locale,
    path: "/submit/status",
    title: t("metaTitle"),
    description: t("metaTitle"),
    visibility: "private",
    noReferrer: true,
  });
}

/**
 * Private submission status (prompt 41). The status token travels in the
 * URL fragment, so it never reaches server logs or a referrer.
 */
export default async function SubmissionStatusPage({ params }: Props) {
  const locale = parseLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({
    locale,
    namespace: "prepkit.growth.status",
  });
  return (
    <main
      id="main-content"
      tabIndex={-1}
      className="mx-auto w-full max-w-pk-content space-y-6 px-4 py-8 outline-none sm:px-6"
    >
      <h1 className="text-2xl font-semibold tracking-tight">{t("title")}</h1>
      {
        await LegalLinks({
          locale,
          slugs: ["submissions", "acceptable-use"],
          notice: "submission",
        })
      }
      <GrowthBoundary
        locale={locale}
        namespaces={["status", "submit", "badge"]}
      >
        <SubmissionStatusView locale={locale} appUrl={siteConfig.url} />
      </GrowthBoundary>
    </main>
  );
}
