import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import Link from "next/link";

import { PageIntro } from "@/components/prepkit/landing/page-intro";
import { LANDING_CONTAINER } from "@/components/prepkit/landing/section";
import { JsonLd } from "@/components/seo/json-ld";
import { parseLocale, prefixLocale } from "@/lib/i18n/config";
import { isFeatureOn } from "@/lib/prepkit/features";
import {
  GUIDE_GROUPS,
  GUIDE_INDEX_PATH,
  guideTopicPath,
  guideTopicsFor,
} from "@/lib/prepkit/guide/topics";
import { prepkitMetadata } from "@/lib/prepkit/metadata";
import { PREPKIT_BRAND_NAME } from "@/lib/prepkit/shell";
import { breadcrumbJsonLd, itemListJsonLd } from "@/lib/seo/jsonld";

type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const locale = parseLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "prepkit.guide.help" });
  return prepkitMetadata({
    locale,
    path: GUIDE_INDEX_PATH,
    title: t("index.metaTitle"),
    description: t("index.metaDescription"),
    visibility: "public",
  });
}

/**
 * Prompt 71 P7.5: the help index, every topic by group. Written steps only,
 * server-rendered for every visitor; the live guide is one link away on
 * each topic page.
 */
export default async function HelpIndexPage({ params }: Props) {
  const locale = parseLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "prepkit.guide" });
  const topics = guideTopicsFor({ targetedPrep: isFeatureOn("targetedPrep") });
  const groups = GUIDE_GROUPS.map((group) => ({
    group,
    topics: topics.filter((topic) => topic.group === group),
  })).filter((entry) => entry.topics.length > 0);
  return (
    <main
      id="main-content"
      tabIndex={-1}
      className="pk-landing w-full flex-1 outline-none"
    >
      <JsonLd
        data={breadcrumbJsonLd([
          { name: PREPKIT_BRAND_NAME, url: prefixLocale("/", locale) },
          {
            name: t("help.index.title"),
            url: prefixLocale(GUIDE_INDEX_PATH, locale),
          },
        ])}
      />
      <JsonLd
        data={itemListJsonLd(
          topics.map((topic) => ({
            name: t(`topics.${topic.id}.title`),
            url: prefixLocale(guideTopicPath(topic.id), locale),
          })),
        )}
      />
      <PageIntro title={t("help.index.title")} lede={t("help.index.lede")} />
      <div
        className={`${LANDING_CONTAINER} grid gap-10 pb-24 pt-6 md:grid-cols-2`}
        data-help-index
      >
        {groups.map(({ group, topics: inGroup }) => (
          <section
            key={group}
            aria-labelledby={`pk-help-${group}`}
            className="space-y-3"
            data-help-group={group}
          >
            <h2
              id={`pk-help-${group}`}
              className="text-lg font-semibold text-pk-ink"
            >
              {t(`groups.${group}`)}
            </h2>
            <ul className="space-y-3">
              {inGroup.map((topic) => (
                <li key={topic.id}>
                  <Link
                    href={prefixLocale(guideTopicPath(topic.id), locale)}
                    className="font-medium text-pk-accent-text underline underline-offset-4"
                  >
                    {t(`topics.${topic.id}.title`)}
                  </Link>
                  <p className="text-sm text-pk-ink-muted">
                    {t(`topics.${topic.id}.summary`)}
                  </p>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </main>
  );
}
