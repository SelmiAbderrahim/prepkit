import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import Link from "next/link";
import { notFound } from "next/navigation";

import { Breadcrumb } from "@/components/prepkit/breadcrumb";
import { pkButtonVariants } from "@/components/prepkit/button";
import { FlashcardsEntry } from "@/components/prepkit/flashcards/flashcards-page";
import { JsonLd } from "@/components/seo/json-ld";
import { type Locale, parseLocale, prefixLocale } from "@/lib/i18n/config";
import {
  directoryPageFacet,
  directoryPath,
} from "@/lib/prepkit/directory-pages";
import { prepkitMetadata } from "@/lib/prepkit/metadata";
import { PREPKIT_PATHS, searchHref } from "@/lib/prepkit/navigation";
import {
  ORIGINAL_QUESTION_INDEX_PATH,
  originalQuestionIndexPath,
  originalQuestionPath,
} from "@/lib/prepkit/original-question-index";
import {
  originalQuestionMode,
  questionPracticePath,
} from "@/lib/prepkit/question-modes";
import { nodeInputId } from "@/lib/prepkit/roadmap-steps";
import { breadcrumbJsonLd, learningResourceJsonLd } from "@/lib/seo/jsonld";
import { siteConfig } from "@/lib/seo/site";
import { db } from "@/server/db/client";
import { directoryIndex } from "@/server/prepkit/directory-pages";
import {
  type PublicOriginalQuestion,
  readOriginalQuestion,
  readRelatedOriginalQuestions,
} from "@/server/prepkit/original-questions";
import { readRoadmapIndex } from "@/server/prepkit/roadmap-pages";
import { practiceQuestionSteps } from "@/server/prepkit/roadmaps";

import {
  OriginalQuestionChips,
  OriginalQuestionLabel,
  OriginalQuestionLinks,
} from "./parts";

export type OriginalQuestionProps = {
  params: Promise<{ locale: string; slug: string }>;
};

/** Plain-text excerpt for the meta description; never cuts mid-surrogate. */
function excerpt(value: string, max = 160) {
  const text = value.replace(/\s+/g, " ").trim();
  const chars = Array.from(text);
  return chars.length <= max ? text : `${chars.slice(0, max - 1).join("")}…`;
}

async function load(rawLocale: string, slug: string) {
  const locale = parseLocale(rawLocale);
  setRequestLocale(locale);
  const question = await readOriginalQuestion(slug);
  if (!question) notFound();
  const copy = question.copies[locale];
  if (!copy) notFound();
  return { locale, question, copy };
}

/**
 * PrepKit original practice question detail (content-depth program,
 * 2026-12-09). Indexable: the page is PrepKit's own work, carries the
 * PrepKit-written label, and names no company.
 */
export async function originalQuestionMetadata(
  props: OriginalQuestionProps,
): Promise<Metadata> {
  const { locale: raw, slug } = await props.params;
  const { locale, question, copy } = await load(raw, slug);
  const t = await getTranslations({
    locale,
    namespace: "prepkit.originalQuestions",
  });
  return prepkitMetadata({
    locale,
    path: originalQuestionPath(question.slug),
    title: t("detail.metaTitle", { title: copy.title }),
    // The prompt is unique per question; a template would repeat per topic.
    description: excerpt(copy.prompt),
    visibility: "public",
  });
}

/** Approved topic and language guide pages for this question, if any. */
async function guidePages(question: PublicOriginalQuestion, locale: Locale) {
  const pages = await directoryIndex();
  const pick = (
    family: "topic" | "language",
    matches: (slug: string) => boolean,
  ) =>
    pages
      .filter((page) => page.family === family && matches(page.slug))
      // Prefer the single-facet page (`/topics/trees`) over a paired one.
      .sort((a, b) => a.slug.length - b.slug.length)[0];
  const topic = pick(
    "topic",
    (slug) => directoryPageFacet("topic", slug)?.topicId === question.topicId,
  );
  const language = question.languageId
    ? pick(
        "language",
        (slug) =>
          directoryPageFacet("language", slug)?.languageId ===
          question.languageId,
      )
    : undefined;
  return [topic, language].flatMap((page) =>
    page
      ? [
          {
            href: prefixLocale(directoryPath(page.family, page.slug), locale),
            title:
              page.editorial.copies[locale]?.title ??
              page.editorial.copies.en?.title ??
              page.slug,
          },
        ]
      : [],
  );
}

export async function OriginalQuestionDetailPage(props: OriginalQuestionProps) {
  const { locale: raw, slug } = await props.params;
  const { locale, question, copy } = await load(raw, slug);
  const t = await getTranslations({
    locale,
    namespace: "prepkit.originalQuestions",
  });
  const registry = await getTranslations({
    locale,
    namespace: "prepkit.registries",
  });
  const shell = await getTranslations({ locale, namespace: "prepkit.shell" });
  const rubric = await getTranslations({
    locale,
    namespace: "prepkit.interview.rubric",
  });
  const directory = await getTranslations({
    locale,
    namespace: "prepkit.directory",
  });
  const [related, guides] = await Promise.all([
    readRelatedOriginalQuestions({
      slug: question.slug,
      topicId: question.topicId,
      languageId: question.languageId,
    }),
    guidePages(question, locale),
  ]);
  // Prompt 64 P1-2: roadmap steps that list this question. A failed read
  // only hides the back links.
  // Hrefs come from the roadmap index, so an embedded roadmap links its
  // role page directly and a roadmap without a public URL is left out.
  const [steps, roadmapIndex] = await Promise.all([
    practiceQuestionSteps(db, question.id).catch(() => []),
    readRoadmapIndex().catch(() => ({ items: [] })),
  ]);
  const roadmapHref = new Map(
    roadmapIndex.items.map((item) => [item.slug, item.href]),
  );
  const usedBy = steps.flatMap((step) => {
    const href = roadmapHref.get(step.roadmapSlug);
    return href ? [{ ...step, href }] : [];
  });
  const topicName = registry(`topics.${question.topicId}`);
  const difficulty = (id: string) =>
    t("difficultyEstimate", {
      difficulty: registry(`difficultyLevels.${id}`),
    });
  const crumbs = [
    { name: "PrepKit", url: prefixLocale("/", locale) },
    {
      name: shell("nav.questions"),
      url: prefixLocale(PREPKIT_PATHS.questions, locale),
    },
    {
      name: t("index.heading"),
      url: prefixLocale(ORIGINAL_QUESTION_INDEX_PATH, locale),
    },
    {
      name: copy.title,
      url: prefixLocale(originalQuestionPath(question.slug), locale),
    },
  ];
  const reviewed = new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    timeZone: "UTC",
  }).format(new Date(question.reviewedAt));
  const continueLinks = [
    ...guides.map((guide) => ({
      href: guide.href,
      label: t("detail.guide", { title: guide.title }),
    })),
    {
      href: searchHref(locale, { topic: question.topicId }),
      label: t("detail.browseTopic", { topic: topicName }),
    },
    {
      href: prefixLocale(
        originalQuestionIndexPath({ topic: question.topicId }),
        locale,
      ),
      label: t("detail.moreOnTopic", { topic: topicName }),
    },
    {
      href: prefixLocale(ORIGINAL_QUESTION_INDEX_PATH, locale),
      label: t("detail.allPractice"),
    },
  ];

  return (
    <main
      id="main-content"
      tabIndex={-1}
      className="mx-auto w-full max-w-pk-content space-y-8 px-4 py-8 outline-none sm:px-6"
    >
      <JsonLd data={breadcrumbJsonLd(crumbs)} />
      <JsonLd
        data={learningResourceJsonLd({
          name: copy.title,
          description: t("detail.metaDescription", { topic: topicName }),
          path: prefixLocale(originalQuestionPath(question.slug), locale),
          inLanguage: siteConfig.localeConfigs[locale].tag,
          learningResourceType: t(`kinds.${question.kind}`),
          educationalLevel: t("difficultyEstimate", {
            difficulty: registry(`difficultyLevels.${question.difficulty}`),
          }),
          teaches: [topicName],
          dateModified: question.updatedAt,
        })}
      />
      <Breadcrumb label={directory("breadcrumbs")} items={crumbs} />
      <header className="max-w-pk-prose space-y-4">
        <h1 className="text-2xl font-semibold tracking-tight">{copy.title}</h1>
        <OriginalQuestionLabel text={t("label")} />
        <OriginalQuestionChips
          locale={locale}
          question={question}
          showPattern
        />
        <p className="text-sm text-pk-ink-muted">
          {t("detail.reviewed")}{" "}
          <time dateTime={question.reviewedAt}>{reviewed}</time>
        </p>
        {/* Prompt 67 A.3: the level and the skills a practice report grades. */}
        {question.seniority || question.rubricDimensions?.length ? (
          <p className="text-sm text-pk-ink-muted" data-oq-level>
            {question.seniority
              ? t("detail.level", {
                  level: t(`detail.levels.${question.seniority}`),
                })
              : null}
            {question.seniority && question.rubricDimensions?.length
              ? " · "
              : null}
            {question.rubricDimensions?.length
              ? t("detail.dimensions", {
                  dimensions: new Intl.ListFormat(locale, {
                    style: "long",
                    type: "conjunction",
                  }).format(
                    question.rubricDimensions.map((key) => rubric(key)),
                  ),
                })
              : null}
          </p>
        ) : null}
        {/* Prompt 68: practise this question's topic as flashcards. */}
        {await FlashcardsEntry({ locale, topicId: question.topicId })}
      </header>
      <section
        aria-labelledby="pk-oq-prompt"
        className="max-w-pk-prose space-y-3"
      >
        <h2 id="pk-oq-prompt" className="text-lg font-semibold">
          {t("detail.promptHeading")}
        </h2>
        <p className="whitespace-pre-line text-base">{copy.prompt}</p>
        {question.snippet ? (
          <figure className="space-y-2">
            <figcaption className="text-sm text-pk-ink-muted">
              {t("detail.snippetLabel")}{" "}
              <bdi>{registry(`languages.${question.snippet.language}`)}</bdi>
            </figcaption>
            {/* Code stays LTR in every locale and is never translated. */}
            <pre
              dir="ltr"
              lang="en"
              translate="no"
              // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling region must be reachable by keyboard (WCAG 2.1.1).
              tabIndex={0}
              aria-label={t("detail.snippetLabel")}
              className="overflow-x-auto rounded-pk-lg border border-pk-line bg-pk-sunken p-4 text-start font-mono text-sm"
            >
              <code>{question.snippet.code}</code>
            </pre>
          </figure>
        ) : null}
        {/* Prompt 64 P1-1: start the interviewer on this exact question.
            Signed-out readers pass through sign-in and come back here; the
            practice page asks for an OpenRouter key before the session. */}
        <div className="flex flex-col items-start gap-2 pt-2">
          <Link
            data-practice-question={question.slug}
            href={prefixLocale(
              questionPracticePath(
                question.slug,
                originalQuestionMode(question.kind, question.topicId),
              ),
              locale,
            )}
            className={pkButtonVariants({ variant: "primary" })}
          >
            {t("detail.practiceCta")}
          </Link>
          <p className="text-sm text-pk-ink-muted">
            {t("detail.practiceHelp")}
          </p>
        </div>
      </section>
      <section
        aria-labelledby="pk-oq-hints"
        className="max-w-pk-prose space-y-3"
      >
        <h2 id="pk-oq-hints" className="text-lg font-semibold">
          {t("detail.hintsHeading")}
        </h2>
        <p className="text-sm text-pk-ink-muted">{t("detail.hintsHelp")}</p>
        <div className="space-y-2">
          {copy.hints.map((hint, index) => (
            <details
              key={hint}
              className="rounded-pk-lg border border-pk-line p-3"
            >
              <summary className="flex min-h-11 cursor-pointer items-center font-semibold">
                {t("detail.hint", { number: index + 1 })}
              </summary>
              <p className="pt-2">{hint}</p>
            </details>
          ))}
        </div>
      </section>
      <section
        aria-labelledby="pk-oq-outline"
        className="max-w-pk-prose space-y-3"
      >
        <h2 id="pk-oq-outline" className="text-lg font-semibold">
          {t("detail.outlineHeading")}
        </h2>
        {/* Prompt 64 P1-1: the existing points stay in the page, folded so
            a reader can try the question before seeing them. */}
        <details
          data-sample-outline
          className="group rounded-pk-lg border border-pk-line p-3"
        >
          <summary className="flex min-h-11 cursor-pointer items-center font-semibold">
            {t("detail.outlineShow")}
          </summary>
          <ul className="ms-5 list-disc space-y-2 pt-2">
            {copy.goodAnswerOutline.map((point) => (
              <li key={point}>{point}</li>
            ))}
          </ul>
        </details>
      </section>
      <section
        aria-labelledby="pk-oq-pitfalls"
        className="max-w-pk-prose space-y-3"
      >
        <h2 id="pk-oq-pitfalls" className="text-lg font-semibold">
          {t("detail.pitfallsHeading")}
        </h2>
        <ul className="ms-5 list-disc space-y-2">
          {copy.pitfalls.map((point) => (
            <li key={point}>{point}</li>
          ))}
        </ul>
      </section>
      <section
        aria-labelledby="pk-oq-follow-ups"
        className="max-w-pk-prose space-y-3"
      >
        <h2 id="pk-oq-follow-ups" className="text-lg font-semibold">
          {t("detail.followUpsHeading")}
        </h2>
        <ul className="ms-5 list-disc space-y-2">
          {copy.followUps.map((point) => (
            <li key={point}>{point}</li>
          ))}
        </ul>
      </section>
      {related.length ? (
        <section
          aria-labelledby="pk-oq-related"
          className="max-w-pk-prose space-y-3"
        >
          <h2 id="pk-oq-related" className="text-lg font-semibold">
            {t("detail.relatedHeading")}
          </h2>
          <OriginalQuestionLinks
            locale={locale}
            items={related}
            difficulty={difficulty}
          />
        </section>
      ) : null}
      {usedBy.length ? (
        <section
          aria-labelledby="pk-oq-roadmaps"
          data-practice-roadmaps
          className="max-w-pk-prose space-y-3"
        >
          <h2 id="pk-oq-roadmaps" className="text-lg font-semibold">
            {t("detail.roadmapsHeading")}
          </h2>
          <ul className="space-y-1">
            {usedBy.map((step) => (
              <li key={step.nodeId}>
                <Link
                  prefetch={false}
                  className="inline-flex min-h-11 items-center underline"
                  href={`${prefixLocale(step.href, locale)}#${nodeInputId(step.nodeId)}`}
                >
                  {t.rich("detail.roadmapStep", {
                    step: () => (
                      <span lang="en" dir="auto">
                        {step.stepTitle}
                      </span>
                    ),
                    roadmap: () => (
                      <span lang="en" dir="auto">
                        {step.roadmapTitle}
                      </span>
                    ),
                  })}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <nav
        aria-labelledby="pk-oq-continue"
        className="max-w-pk-prose space-y-3"
      >
        <h2 id="pk-oq-continue" className="text-lg font-semibold">
          {t("detail.continueHeading")}
        </h2>
        <ul className="space-y-1">
          {continueLinks.map((link) => (
            <li key={link.href}>
              <Link
                prefetch={false}
                className="inline-flex min-h-11 min-w-11 items-center underline"
                href={link.href}
              >
                {link.label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </main>
  );
}
