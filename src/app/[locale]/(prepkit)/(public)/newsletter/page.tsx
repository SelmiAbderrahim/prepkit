import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { newsletterSignupProps } from "@/components/prepkit/growth/newsletter-section";
import { NewsletterSignup } from "@/components/prepkit/growth/newsletter-signup";
import { JsonLd } from "@/components/seo/json-ld";
import { parseLocale, prefixLocale } from "@/lib/i18n/config";
import { prepkitMetadata } from "@/lib/prepkit/metadata";
import { breadcrumbJsonLd } from "@/lib/seo/jsonld";

type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const locale = parseLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({
    locale,
    namespace: "prepkit.growth.newsletter",
  });
  return prepkitMetadata({
    locale,
    path: "/newsletter",
    title: t("metaTitle"),
    description: t("metaDescription"),
    visibility: "public",
  });
}

/**
 * Newsletter page (prompt 41). Explains exactly what is sent, then offers
 * the optional double opt-in form. Nothing on PrepKit requires it.
 */
export default async function NewsletterPage({ params }: Props) {
  const locale = parseLocale((await params).locale);
  setRequestLocale(locale);
  const [t, newsletter] = await Promise.all([
    getTranslations({ locale, namespace: "prepkit.growth.newsletter" }),
    newsletterSignupProps({
      locale,
      surface: "newsletter_page",
      compact: true,
    }),
  ]);
  return (
    <main
      id="main-content"
      tabIndex={-1}
      className="mx-auto w-full max-w-pk-prose space-y-8 px-4 py-8 outline-none sm:px-6"
    >
      <JsonLd
        data={breadcrumbJsonLd([
          { name: "PrepKit", url: prefixLocale("/", locale) },
          { name: t("pageTitle"), url: prefixLocale("/newsletter", locale) },
        ])}
      />
      <header className="space-y-3">
        <h1 className="text-2xl font-semibold tracking-tight">
          {t("pageTitle")}
        </h1>
        <p className="text-lg text-pk-ink-muted">{t("pageIntro")}</p>
      </header>
      <section aria-labelledby="newsletter-what" className="space-y-3">
        <h2 id="newsletter-what" className="text-lg font-semibold">
          {t("whatTitle")}
        </h2>
        <ul className="list-disc space-y-2 ps-5 text-pk-ink">
          <li>{t("whatItems.resources")}</li>
          <li>{t("whatItems.policies")}</li>
          <li>{t("whatItems.control")}</li>
        </ul>
        <p className="text-sm text-pk-ink-muted">{t("sponsorNote")}</p>
      </section>
      <NewsletterSignup {...newsletter} />
    </main>
  );
}
