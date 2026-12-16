import type { Metadata } from "next";
import {
  getFormatter,
  getTranslations,
  setRequestLocale,
} from "next-intl/server";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import { GuideHelpCta } from "@/components/prepkit/guide/guide-help-cta";
import { PageIntro } from "@/components/prepkit/landing/page-intro";
import { LANDING_CONTAINER } from "@/components/prepkit/landing/section";
import { JsonLd } from "@/components/seo/json-ld";
import { type Locale, parseLocale, prefixLocale } from "@/lib/i18n/config";
import { isFeatureOn } from "@/lib/prepkit/features";
import { GUIDE_LINK_PARAM } from "@/lib/prepkit/guide/entry";
import { isLiveGuideId } from "@/lib/prepkit/guide/ids";
import {
  GUIDE_INDEX_PATH,
  type GuideTopic,
  guideTopicById,
  guideTopicPath,
} from "@/lib/prepkit/guide/topics";
import { prepkitMetadata } from "@/lib/prepkit/metadata";
import {
  PREPKIT_BRAND_NAME,
  PREPKIT_PATHS,
  authFlowHref,
} from "@/lib/prepkit/shell";
import { breadcrumbJsonLd, guideJsonLd } from "@/lib/seo/jsonld";

type Props = { params: Promise<{ locale: string; slug: string }> };

/** The topic of this deployment, or `undefined` (unknown, or its feature switch is off). */
function topicOf(slug: string): GuideTopic | undefined {
  return guideTopicById(slug, { targetedPrep: isFeatureOn("targetedPrep") });
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale: raw, slug } = await params;
  const locale = parseLocale(raw);
  setRequestLocale(locale);
  const topic = topicOf(slug);
  if (!topic) return {};
  const t = await getTranslations({ locale, namespace: "prepkit.guide" });
  return prepkitMetadata({
    locale,
    path: guideTopicPath(topic.id),
    title: t("help.topic.metaTitle", {
      title: t(`topics.${topic.id}.title`),
    }),
    description: t(`topics.${topic.id}.summary`),
    visibility: "public",
  });
}

/** Where the live guide starts: its own member page, or the overview for a task that begins on a public page. */
function liveHref(topic: GuideTopic, locale: Locale): string {
  const page = topic.start.startsWith(PREPKIT_PATHS.member)
    ? topic.start
    : PREPKIT_PATHS.member;
  return `${prefixLocale(page, locale)}?${GUIDE_LINK_PARAM}=${topic.id}`;
}

/**
 * Prompt 71 P7.5: one help topic. Written steps a reader can follow without
 * an account, the topics around it, and a way into the live guide: straight
 * in for a signed-in member, through sign-in (which returns to the guide)
 * for everyone else. Same HTML for every visitor; no screenshots.
 */
export default async function HelpTopicPage({ params }: Props) {
  const { locale: raw, slug } = await params;
  const locale = parseLocale(raw);
  setRequestLocale(locale);
  const topic = topicOf(slug);
  if (!topic) notFound();
  const t = await getTranslations({ locale, namespace: "prepkit.guide" });
  const format = await getFormatter({ locale });
  const title = t(`topics.${topic.id}.title`);
  const path = guideTopicPath(topic.id);
  const live = isLiveGuideId(topic.id);
  const memberHref = live
    ? liveHref(topic, locale)
    : prefixLocale(PREPKIT_PATHS.member, locale);
  const related = topic.related
    .map((id) => topicOf(id))
    .filter((item): item is GuideTopic => Boolean(item));
  const strong = (chunks: ReactNode) => (
    <strong className="font-semibold text-pk-ink">{chunks}</strong>
  );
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
          { name: title, url: prefixLocale(path, locale) },
        ])}
      />
      <JsonLd
        data={guideJsonLd({
          title,
          description: t(`topics.${topic.id}.summary`),
          path: prefixLocale(path, locale),
          dateModified: topic.updatedOn,
        })}
      />
      <PageIntro title={title} lede={t(`topics.${topic.id}.summary`)}>
        <nav aria-label={t("help.topic.breadcrumb")} className="mt-3 text-sm">
          <Link
            href={prefixLocale(GUIDE_INDEX_PATH, locale)}
            className="text-pk-accent-text underline underline-offset-4"
          >
            {t("help.topic.back")}
          </Link>
        </nav>
      </PageIntro>
      <div
        className={`${LANDING_CONTAINER} grid gap-10 pb-24 pt-6 lg:grid-cols-[minmax(0,44rem)_minmax(0,18rem)] lg:items-start`}
        data-help-topic={topic.id}
      >
        <div className="min-w-0 space-y-6">
          <section aria-labelledby="pk-help-steps" className="space-y-4">
            <h2
              id="pk-help-steps"
              className="text-lg font-semibold text-pk-ink"
            >
              {t("help.topic.steps")}
            </h2>
            <ol className="space-y-5">
              {topic.steps.map((step, index) => (
                <li
                  key={step}
                  id={`step-${step}`}
                  className="flex gap-3"
                  data-help-step={step}
                >
                  <span
                    aria-hidden
                    className="inline-flex size-7 shrink-0 items-center justify-center rounded-full border border-pk-line text-sm font-medium text-pk-ink-muted"
                  >
                    {index + 1}
                  </span>
                  <div className="min-w-0 space-y-1">
                    <h3 className="font-semibold text-pk-ink">
                      {t(`topics.${topic.id}.steps.${step}.title`)}
                    </h3>
                    <p className="text-pk-ink-muted">
                      {t.rich(`topics.${topic.id}.steps.${step}.text`, {
                        ui: strong,
                      })}
                    </p>
                  </div>
                </li>
              ))}
            </ol>
          </section>
          <p className="text-sm text-pk-ink-muted" data-help-checked>
            {t("help.topic.checked", {
              date: format.dateTime(new Date(`${topic.updatedOn}T00:00:00Z`), {
                dateStyle: "long",
                timeZone: "UTC",
              }),
            })}
          </p>
        </div>
        <aside className="space-y-6 lg:sticky lg:top-24">
          <section
            aria-labelledby="pk-help-live"
            className="space-y-3 rounded-pk-lg border border-pk-line bg-pk-surface p-5"
            data-help-live
          >
            <h2
              id="pk-help-live"
              className="text-base font-semibold text-pk-ink"
            >
              {live ? t("help.topic.liveTitle") : t("help.topic.launcherTitle")}
            </h2>
            <p className="text-sm text-pk-ink-muted">
              {live ? t("help.topic.liveBody") : t("help.topic.launcherBody")}
            </p>
            <GuideHelpCta
              memberHref={memberHref}
              signInHref={authFlowHref(
                locale,
                PREPKIT_PATHS.signIn,
                memberHref,
              )}
              memberLabel={
                live ? t("help.topic.ctaMember") : t("help.topic.ctaOverview")
              }
              signInLabel={t("help.topic.ctaSignIn")}
            />
          </section>
          {related.length > 0 ? (
            <section aria-labelledby="pk-help-related" className="space-y-2">
              <h2
                id="pk-help-related"
                className="text-base font-semibold text-pk-ink"
              >
                {t("help.topic.related")}
              </h2>
              <ul className="space-y-1">
                {related.map((item) => (
                  <li key={item.id}>
                    <Link
                      href={prefixLocale(guideTopicPath(item.id), locale)}
                      className="inline-flex min-h-11 items-center text-pk-accent-text underline underline-offset-4"
                    >
                      {t(`topics.${item.id}.title`)}
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </aside>
      </div>
    </main>
  );
}
