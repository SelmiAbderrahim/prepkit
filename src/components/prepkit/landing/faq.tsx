import { ArrowRight } from "lucide-react";
import { getTranslations } from "next-intl/server";
import Link from "next/link";

import { type Locale, prefixLocale } from "@/lib/i18n/config";
import {
  LANDING_FAQ_IDS,
  LANDING_TOP_FAQ_IDS,
  type LandingFaqId,
} from "@/lib/prepkit/landing";
import { PREPKIT_PATHS } from "@/lib/prepkit/shell";

import { FaqAccordion } from "./faq-accordion";
import { LANDING_CONTAINER } from "./section";

export type LandingFaq = { id: LandingFaqId; question: string; answer: string };

/**
 * FAQ pairs, resolved once so the visible list and JSON-LD match exactly.
 * `ids` picks a subset (the landing shows the top five; /faq shows all).
 */
export async function landingFaqs(
  locale: Locale,
  ids: readonly LandingFaqId[] = LANDING_FAQ_IDS,
): Promise<LandingFaq[]> {
  const t = await getTranslations({ locale, namespace: "prepkit.landing.faq" });
  return ids.map((id) => ({
    id,
    question: t(`items.${id}.q`),
    answer: t(`items.${id}.a`),
  }));
}

export const landingTopFaqs = (locale: Locale) =>
  landingFaqs(locale, LANDING_TOP_FAQ_IDS);

/**
 * The five most common objections as an accordion, closed by default, with
 * the rest on /faq. The same array feeds the `FAQPage` structured data.
 */
export async function FaqSection({
  locale,
  faqs,
}: {
  locale: Locale;
  faqs: LandingFaq[];
}) {
  const t = await getTranslations({ locale, namespace: "prepkit.landing" });
  return (
    <section
      id="pk-landing-faq"
      aria-labelledby="pk-landing-faq-heading"
      className="pk-section"
    >
      <div className={`${LANDING_CONTAINER} grid gap-10 lg:grid-cols-12`}>
        <div className="lg:col-span-4">
          <h2
            id="pk-landing-faq-heading"
            className="pk-display text-pk-h2-sm text-pk-ink lg:text-pk-h2"
          >
            {t("faq.title")}
          </h2>
          <Link
            prefetch={false}
            href={prefixLocale(PREPKIT_PATHS.faq, locale)}
            className="mt-4 inline-flex min-h-11 items-center gap-1 text-sm font-medium text-pk-accent-text underline-offset-4 hover:underline"
          >
            {t("faq.all")}
            <ArrowRight aria-hidden className="size-4 rtl:rotate-180" />
          </Link>
        </div>
        <div className="lg:col-span-8">
          <FaqAccordion items={faqs} defaultOpen={null} />
        </div>
      </div>
    </section>
  );
}
