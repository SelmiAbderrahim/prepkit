import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { pkButtonVariants } from "@/components/prepkit/button";
import { landingFaqs } from "@/components/prepkit/landing/faq";
import { FaqAccordion } from "@/components/prepkit/landing/faq-accordion";
import { PageIntro } from "@/components/prepkit/landing/page-intro";
import { LANDING_CONTAINER } from "@/components/prepkit/landing/section";
import { JsonLd } from "@/components/seo/json-ld";
import { parseLocale, prefixLocale } from "@/lib/i18n/config";
import { prepkitMetadata } from "@/lib/prepkit/metadata";
import { PREPKIT_BRAND_NAME, PREPKIT_PATHS } from "@/lib/prepkit/shell";
import { breadcrumbJsonLd, faqJsonLd } from "@/lib/seo/jsonld";

type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const locale = parseLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "prepkit.faqPage" });
  return prepkitMetadata({
    locale,
    path: PREPKIT_PATHS.faq,
    title: t("meta.title"),
    description: t("meta.description"),
    visibility: "public",
  });
}

/** Every FAQ entry in one accordion; the same array feeds `FAQPage`. */
export default async function FaqPage({ params }: Props) {
  const locale = parseLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "prepkit.faqPage" });
  const faqs = await landingFaqs(locale);
  return (
    <main
      id="main-content"
      tabIndex={-1}
      className="pk-landing pk-grain w-full flex-1 outline-none"
    >
      <JsonLd
        data={faqJsonLd(
          faqs.map((faq) => ({ question: faq.question, answer: faq.answer })),
        )}
      />
      <JsonLd
        data={breadcrumbJsonLd([
          { name: PREPKIT_BRAND_NAME, url: prefixLocale("/", locale) },
          { name: t("title"), url: prefixLocale(PREPKIT_PATHS.faq, locale) },
        ])}
      />
      <PageIntro title={t("title")} lede={t("lede")} />
      {/* Prompt 70 P3-9: the answers keep the text-page width; the space
          beside them holds the next step, not empty canvas. */}
      <div
        className={`${LANDING_CONTAINER} grid gap-10 pb-24 lg:grid-cols-[minmax(0,48rem)_minmax(0,18rem)] lg:items-start lg:pb-32`}
        data-faq-layout
      >
        <div className="min-w-0">
          <FaqAccordion items={faqs} defaultOpen={null} />
        </div>
        <aside
          aria-labelledby="pk-faq-stuck"
          className="space-y-3 rounded-pk-lg border border-pk-line bg-pk-surface p-5 lg:sticky lg:top-24"
          data-faq-support
        >
          <h2 id="pk-faq-stuck" className="text-base font-semibold text-pk-ink">
            {t("stuckTitle")}
          </h2>
          <p className="text-sm text-pk-ink-muted">{t("stuckBody")}</p>
          <a
            href={prefixLocale(`${PREPKIT_PATHS.member}/support/new`, locale)}
            className={pkButtonVariants({ variant: "secondary" })}
          >
            {t("stuckLink")}
          </a>
        </aside>
      </div>
    </main>
  );
}
