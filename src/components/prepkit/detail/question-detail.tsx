import { ExternalLink } from "lucide-react";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import Link from "next/link";
import { notFound } from "next/navigation";
import { DirectoryBacklinks } from "../directory-backlinks";
import { StudyLinks } from "../study-links";

import { pkButtonVariants } from "@/components/prepkit/button";
import { JsonLd } from "@/components/seo/json-ld";
import { type Locale, parseLocale, prefixLocale } from "@/lib/i18n/config";
import { licenseName } from "@/lib/prepkit/license-labels";
import { prepkitMetadata } from "@/lib/prepkit/metadata";
import { searchHref } from "@/lib/prepkit/navigation";
import {
  questionModeForTopic,
  questionPracticePath,
} from "@/lib/prepkit/question-modes";
import { breadcrumbJsonLd, faqJsonLd } from "@/lib/seo/jsonld";
import {
  type QuestionDetailData,
  readQuestionDetail,
} from "@/server/prepkit/detail-pages";

import { AttributionFooter } from "../attribution-footer";
import { LicenseNotice, SourceLanguageNotice } from "../notices";
import {
  DetailActions,
  DetailBreadcrumbs,
  DetailSection,
  FaqList,
  KeyFacts,
  LinkList,
  StepList,
} from "./detail-parts";
import type { DetailProps } from "./listing-detail";
import { MemberActionsBoundary } from "./member-boundary";

const LIST_NAMES: Record<string, string> = {
  blind_75: "Blind 75",
  grind_75: "Grind 75",
  neetcode_150: "NeetCode 150",
};

function safeHref(value: string): string | null {
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:"
      ? url.toString()
      : null;
  } catch {
    return null;
  }
}

/** Patterns with PrepKit-authored notes under `questionPatternGuides`. */
const PATTERN_GUIDES = new Set([
  "arrays",
  "backtracking",
  "binary-search",
  "bit-manipulation",
  "dynamic-programming",
  "graphs",
  "greedy",
  "heaps",
  "intervals",
  "linked-lists",
  "mathematics",
  "recursion",
  "sliding-window",
  "stacks",
  "strings",
  "system-design",
  "trees",
  "two-pointers",
]);

/** Pattern IDs are stored source-language slugs, shown as plain words. */
function patternName(id: string) {
  return id.replace(/[-_]+/g, " ");
}

async function questionCopy(locale: Locale, data: QuestionDetailData) {
  const t = await getTranslations({ locale, namespace: "prepkit" });
  const { question } = data;
  const href = safeHref(question.externalUrl);
  const values = {
    title: question.title,
    pattern: patternName(question.patternId),
    topic: t(`registries.topics.${question.topicId}`),
    difficulty: t(`registries.difficultyLevels.${question.difficulty}`),
    host: href ? new URL(href).host : question.externalUrl,
  };
  const faqs = [
    {
      question: t("detail.question.faq.whereQuestion", values),
      answer: t("detail.question.faq.whereAnswer", values),
    },
    {
      question: t("detail.question.faq.patternQuestion", values),
      answer: t("detail.question.faq.patternAnswer", values),
    },
  ];
  return { t, href, values, faqs };
}

/**
 * Question pages are title and link references: the problem statement stays
 * on the original site. They are `noindex, follow` so the topic and company
 * pages remain the index targets for this intent.
 */
export async function questionDetailMetadata(
  props: DetailProps,
): Promise<Metadata> {
  const { locale: raw, slug } = await props.params;
  const locale = parseLocale(raw);
  setRequestLocale(locale);
  const data = await readQuestionDetail(slug);
  if (!data) notFound();
  const { t, values } = await questionCopy(locale, data);
  return prepkitMetadata({
    locale,
    path: `/questions/${slug}`,
    title: t("detail.question.metaTitle", values),
    description: t("detail.question.metaDescription", values),
    visibility: "utility",
  });
}

export async function QuestionDetailPage(props: DetailProps) {
  const { locale: raw, slug } = await props.params;
  const locale = parseLocale(raw);
  setRequestLocale(locale);
  const data = await readQuestionDetail(slug);
  if (!data) notFound();
  const { question } = data;
  const { t, href, values, faqs } = await questionCopy(locale, data);
  const topicHref = searchHref(locale, { topic: question.topicId });
  const path = `/${locale}/questions/${slug}`;
  const crumbs = [
    { name: "PrepKit", url: `/${locale}` },
    { name: t("directory.browse"), url: `/${locale}/browse` },
    { name: values.topic, url: topicHref },
    { name: question.title, url: path },
  ];
  const parents = [
    ...data.parents.map((parent) => ({
      href: `/${locale}${parent.path}`,
      label: parent.titles[locale] ?? parent.titles.en ?? parent.path,
    })),
    { href: topicHref, label: values.topic },
  ];

  return (
    <MemberActionsBoundary locale={locale}>
      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto w-full max-w-pk-content space-y-8 px-4 py-8 outline-none sm:px-6"
      >
        <JsonLd data={breadcrumbJsonLd(crumbs)} />
        <JsonLd data={faqJsonLd(faqs)} />
        <DetailBreadcrumbs locale={locale} crumbs={crumbs} />
        <header className="max-w-pk-prose space-y-4">
          <p className="text-sm text-pk-ink-muted">
            {t("detail.families.question")} · {values.topic}
          </p>
          <h1
            className="text-2xl font-semibold tracking-tight"
            lang="en"
            dir="auto"
          >
            {question.title}
          </h1>
          <p data-directory-answer className="text-lg text-pk-ink-muted">
            {t("detail.question.summary", values)}
          </p>
          <p className="text-sm text-pk-ink-muted">
            {t("detail.question.referenceNote")}
          </p>
          <div className="flex flex-wrap items-center gap-3">
            {/* Prompt 61 P2.3: practice happens in PrepKit; the practice
                page re-validates the slug as an approved, mapped question. */}
            <Link
              prefetch={false}
              href={prefixLocale(
                questionPracticePath(
                  question.slug,
                  questionModeForTopic(question.topicId),
                ),
                locale,
              )}
              className={pkButtonVariants()}
            >
              {t("detail.question.practiceHere")}
              <span className="sr-only">
                : <span lang="en">{question.title}</span>
              </span>
            </Link>
            {href ? (
              <a
                href={href}
                rel="noopener noreferrer"
                target="_blank"
                className={pkButtonVariants({ variant: "secondary" })}
              >
                {t("detail.question.practice")}
                <span className="sr-only">
                  : <span lang="en">{question.title}</span>{" "}
                  {t("ui.listing.opensOriginal")}
                </span>
                <ExternalLink aria-hidden />
              </a>
            ) : null}
          </div>
        </header>
        <DetailActions
          locale={locale}
          targetType="question"
          targetId={question.id}
          title={question.title}
        />
        <SourceLanguageNotice locale={locale} />
        {question.license === "cc-by-sa-4.0" ? (
          <LicenseNotice
            locale={locale}
            variant="share-alike"
            license={question.license}
            work={question.title}
            author={question.attribution.party}
          />
        ) : null}
        <KeyFacts
          locale={locale}
          facts={[
            { label: t("detail.facts.topic"), value: values.topic },
            {
              label: t("detail.facts.pattern"),
              value: <span lang="en">{values.pattern}</span>,
            },
            { label: t("detail.facts.difficulty"), value: values.difficulty },
            {
              label: t("detail.facts.lists"),
              value: question.listMemberships.length ? (
                <span lang="en">
                  {question.listMemberships
                    .map((id) => LIST_NAMES[id] ?? id)
                    .join(", ")}
                </span>
              ) : (
                t("detail.facts.none")
              ),
            },
            ...(href
              ? [
                  {
                    label: t("detail.facts.website"),
                    value: <span dir="ltr">{values.host}</span>,
                  },
                ]
              : []),
            {
              label: t("detail.facts.license"),
              value: <span lang="en">{licenseName(question.license)}</span>,
            },
          ]}
        />
        <DetailSection id="steps" heading={t("detail.sections.steps")}>
          <StepList
            steps={[
              t("detail.question.steps.read"),
              t("detail.question.steps.attempt"),
              t("detail.question.steps.review"),
            ]}
          />
        </DetailSection>
        {/* 3x prompt 06: PrepKit-authored pattern notes, labeled as PrepKit
            content and never derived from the problem or a solution. */}
        {PATTERN_GUIDES.has(question.patternId) ? (
          <DetailSection
            id="pattern-guide"
            heading={t("detail.question.patternGuide.heading", {
              pattern: t(`registries.topics.${question.patternId}`),
            })}
          >
            <p className="text-sm text-pk-ink-muted">
              {t("detail.question.patternGuide.label")}
            </p>
            <dl className="space-y-3">
              {[
                [
                  t("detail.question.patternGuide.what"),
                  t(`questionPatternGuides.${question.patternId}.what`),
                ],
                [
                  t("detail.question.patternGuide.when"),
                  t(`questionPatternGuides.${question.patternId}.when`),
                ],
                [
                  t("detail.question.patternGuide.pitfalls"),
                  t(`questionPatternGuides.${question.patternId}.pitfalls`),
                ],
              ].map(([term, text]) => (
                <div key={term}>
                  <dt className="font-semibold">{term}</dt>
                  <dd>{text}</dd>
                </div>
              ))}
            </dl>
          </DetailSection>
        ) : null}
        <StudyLinks locale={locale} identity={`question:${question.slug}`} />
        <DirectoryBacklinks
          locale={locale}
          kind="question"
          slug={question.slug}
        />
        <DetailSection id="parents" heading={t("detail.sections.parents")}>
          <LinkList links={parents} />
        </DetailSection>
        {data.related.length ? (
          <DetailSection
            id="related"
            heading={t("detail.sections.relatedQuestions")}
          >
            <LinkList
              links={data.related.map((item) => ({
                href: `/${locale}/questions/${item.slug}`,
                label: item.title,
                sourceLanguage: true,
              }))}
            />
          </DetailSection>
        ) : null}
        <DetailSection id="faq" heading={t("detail.sections.faq")}>
          <FaqList faqs={faqs} />
        </DetailSection>
        <DetailSection id="source" heading={t("detail.sections.source")}>
          <AttributionFooter
            locale={locale}
            source={{
              ...question.attribution,
              license: question.license,
              sourceRepo: question.sourceRepo,
              sourceCommit: question.sourceCommit,
              lastSynced: question.lastSynced?.toISOString() ?? null,
              record: { kind: "question" },
            }}
          />
        </DetailSection>
      </main>
    </MemberActionsBoundary>
  );
}
