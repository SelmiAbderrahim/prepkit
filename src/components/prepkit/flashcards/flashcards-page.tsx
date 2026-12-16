import type { Metadata } from "next";
import type { AbstractIntlMessages } from "next-intl";
import {
  getMessages,
  getTranslations,
  setRequestLocale,
} from "next-intl/server";
import Link from "next/link";
import { type ReactNode, cache } from "react";

import { LocaleMessages } from "@/components/locale-messages";
import { Breadcrumb } from "@/components/prepkit/breadcrumb";
import { pkButtonVariants } from "@/components/prepkit/button";
import { OriginalQuestionLabel } from "@/components/prepkit/original-questions/parts";
import { StatePanel } from "@/components/prepkit/state-panel";
import { QueryProviders } from "@/components/query-providers";
import { JsonLd } from "@/components/seo/json-ld";
import { prepkitClientMessages } from "@/lib/i18n/client-messages";
import { type Locale, parseLocale, prefixLocale } from "@/lib/i18n/config";
import { FLASHCARDS_PATH, FLASHCARD_DECK_SIZE } from "@/lib/prepkit/flashcards";
import { prepkitMetadata } from "@/lib/prepkit/metadata";
import { PREPKIT_PATHS } from "@/lib/prepkit/navigation";
import {
  ORIGINAL_QUESTION_FILTER_KEYS,
  ORIGINAL_QUESTION_INDEX_PATH,
  type OriginalQuestionFilterKey,
  type OriginalQuestionFilters,
  type ParsedOriginalQuestionParams,
  hasOriginalQuestionFilters,
  originalQuestionPath,
  parseOriginalQuestionParams,
} from "@/lib/prepkit/original-question-index";
import { breadcrumbJsonLd } from "@/lib/seo/jsonld";
import { cn } from "@/lib/utils";
import {
  type OriginalQuestionFacets,
  readOriginalQuestionDeck,
  readOriginalQuestionFacets,
} from "@/server/prepkit/original-questions";

import { type DeckCard, FlashcardDeck } from "./flashcard-deck";

/**
 * Prompt 68: `/questions/practice/flashcards`, a self-quiz over PrepKit's
 * own approved practice questions (never catalog questions). Filters reuse
 * the practice index contract; a deck holds up to 30 cards in the index's
 * fixed order, `page` gives the next 30. The bare page is an index target;
 * filtered and paged views are `noindex, follow` with the canonical on the
 * bare page. Free for everyone, signed in or not.
 */
export type FlashcardsProps = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

type Loaded =
  | {
      kind: "ok";
      parsed: ParsedOriginalQuestionParams;
      facets: OriginalQuestionFacets;
      deck: Awaited<ReturnType<typeof readOriginalQuestionDeck>>;
    }
  | { kind: "error"; parsed: ParsedOriginalQuestionParams };

const loadParsed = cache(async (key: string): Promise<Loaded> => {
  const parsed = JSON.parse(key) as ParsedOriginalQuestionParams;
  try {
    const [facets, deck] = await Promise.all([
      readOriginalQuestionFacets(),
      readOriginalQuestionDeck({
        ...parsed.filters,
        page: parsed.page,
        size: FLASHCARD_DECK_SIZE,
      }),
    ]);
    return { kind: "ok", parsed, facets, deck };
  } catch {
    return { kind: "error", parsed };
  }
});
function load(query: Record<string, string | string[] | undefined>) {
  return loadParsed(JSON.stringify(parseOriginalQuestionParams(query)));
}

/** Locale-less deck path with filters and page, in a fixed order. */
export function flashcardsPath(
  filters: OriginalQuestionFilters = {},
  page = 1,
): string {
  const query = new URLSearchParams();
  for (const key of ORIGINAL_QUESTION_FILTER_KEYS) {
    const value = filters[key];
    if (value) query.set(key, value);
  }
  if (page > 1) query.set("page", String(page));
  const search = query.toString();
  return search ? `${FLASHCARDS_PATH}?${search}` : FLASHCARDS_PATH;
}

export async function flashcardsMetadata({
  params,
  searchParams,
}: FlashcardsProps): Promise<Metadata> {
  const locale = parseLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "prepkit.flashcards" });
  const result = await load(await searchParams);
  const indexable =
    result.kind === "ok" &&
    result.facets.total > 0 &&
    result.parsed.page === 1 &&
    result.parsed.ignored.length === 0 &&
    !hasOriginalQuestionFilters(result.parsed.filters);
  return prepkitMetadata({
    locale,
    path: FLASHCARDS_PATH,
    title: t("metaTitle"),
    description: t("metaDescription"),
    visibility: indexable ? "public" : "utility",
  });
}

/** Client context for the deck: the shared catalog plus the deck's copy. */
async function FlashcardsBoundary({
  locale,
  children,
}: {
  locale: Locale;
  children: ReactNode;
}) {
  const messages = await getMessages({ locale });
  const base = prepkitClientMessages(messages);
  const prepkit = (messages.prepkit ?? {}) as AbstractIntlMessages;
  return (
    <LocaleMessages
      locale={locale}
      messages={{
        ...base,
        prepkit: {
          ...((base.prepkit ?? {}) as AbstractIntlMessages),
          flashcards: prepkit.flashcards ?? {},
        },
      }}
    >
      <QueryProviders>{children}</QueryProviders>
    </LocaleMessages>
  );
}

const chipClass =
  "inline-flex min-h-11 items-center rounded-full border border-pk-line px-3 text-sm text-pk-ink underline-offset-4 hover:underline";
const activeChipClass =
  "border-pk-accent-text bg-pk-accent-soft font-semibold text-pk-accent-text";

export async function FlashcardsPage({
  params,
  searchParams,
}: FlashcardsProps) {
  const locale: Locale = parseLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "prepkit.flashcards" });
  const questions = await getTranslations({
    locale,
    namespace: "prepkit.originalQuestions",
  });
  const registry = await getTranslations({
    locale,
    namespace: "prepkit.registries",
  });
  const shell = await getTranslations({ locale, namespace: "prepkit.shell" });
  const directory = await getTranslations({
    locale,
    namespace: "prepkit.directory",
  });
  const result = await load(await searchParams);
  const { filters } = result.parsed;
  const href = (next: OriginalQuestionFilters, page = 1) =>
    prefixLocale(flashcardsPath(next, page), locale);
  const barePath = prefixLocale(FLASHCARDS_PATH, locale);
  const crumbs = [
    { name: "PrepKit", url: prefixLocale("/", locale) },
    {
      name: shell("nav.questions"),
      url: prefixLocale(PREPKIT_PATHS.questions, locale),
    },
    {
      name: questions("index.heading"),
      url: prefixLocale(ORIGINAL_QUESTION_INDEX_PATH, locale),
    },
    { name: t("breadcrumb"), url: barePath },
  ];
  const valueLabel = (key: OriginalQuestionFilterKey, id: string) =>
    key === "topic"
      ? registry(`topics.${id}`)
      : key === "language"
        ? registry(`languages.${id}`)
        : key === "kind"
          ? questions(`kinds.${id}`)
          : registry(`difficultyLevels.${id}`);
  const groupLabel: Record<OriginalQuestionFilterKey, string> = {
    topic: questions("chips.topic"),
    language: questions("chips.language"),
    kind: questions("chips.kind"),
    difficulty: questions("chips.difficulty"),
  };
  const facetValues = (
    facets: OriginalQuestionFacets,
    key: OriginalQuestionFilterKey,
  ) =>
    key === "topic"
      ? facets.topics
      : key === "language"
        ? facets.languages
        : key === "kind"
          ? facets.kinds
          : facets.difficulties;
  const cards: DeckCard[] =
    result.kind === "ok"
      ? result.deck.cards.flatMap((card) => {
          const copy = card.copies[locale] ?? card.copies.en;
          if (!copy) return [];
          return [
            {
              slug: card.slug,
              href: prefixLocale(originalQuestionPath(card.slug), locale),
              title: copy.title,
              prompt: copy.prompt,
              hints: copy.hints,
              outline: copy.goodAnswerOutline,
              pitfalls: copy.pitfalls,
              snippet: card.snippet
                ? {
                    language: card.snippet.language,
                    label: t("snippetLabel", {
                      language: registry(`languages.${card.snippet.language}`),
                    }),
                    code: card.snippet.code,
                  }
                : null,
              difficulty: questions("difficultyEstimate", {
                difficulty: registry(`difficultyLevels.${card.difficulty}`),
              }),
              topic: registry(`topics.${card.topicId}`),
            },
          ];
        })
      : [];
  const nextHref =
    result.kind === "ok" && result.deck.page < result.deck.pageCount
      ? href(filters, result.deck.page + 1)
      : null;
  return (
    <main
      id="main-content"
      tabIndex={-1}
      className="mx-auto w-full max-w-pk-content space-y-6 px-4 py-8 outline-none sm:px-6"
      data-flashcards-page
    >
      <JsonLd data={breadcrumbJsonLd(crumbs)} />
      <Breadcrumb label={directory("breadcrumbs")} items={crumbs} />
      <header className="max-w-pk-prose space-y-3">
        <h1 className="text-2xl font-semibold tracking-tight text-pk-ink">
          {t("heading")}
        </h1>
        <p className="text-pk-ink-muted">{t("intro")}</p>
        <p
          className="rounded-pk-lg border border-pk-line bg-pk-sunken p-3 text-sm text-pk-ink"
          data-flashcards-self-assessment
        >
          {t("selfAssessment")}
        </p>
      </header>
      {result.kind === "error" ? (
        <StatePanel
          kind="error"
          live
          title={t("errorTitle")}
          body={t("errorBody")}
          primaryAction={
            <a href={barePath} className={pkButtonVariants()}>
              {t("retry")}
            </a>
          }
        />
      ) : (
        <>
          {result.parsed.ignored.length ? (
            <p
              role="status"
              className="rounded-pk-lg border border-pk-line bg-pk-sunken p-4 text-sm text-pk-ink"
            >
              {questions("index.ignoredNotice")}
            </p>
          ) : null}
          <details
            className="rounded-pk-lg border border-pk-line"
            open={hasOriginalQuestionFilters(filters)}
          >
            <summary className="flex min-h-11 cursor-pointer items-center px-4 font-semibold">
              {t("filtersHeading")}
            </summary>
            <nav aria-label={t("filtersHeading")} className="space-y-4 p-4">
              {ORIGINAL_QUESTION_FILTER_KEYS.map((key) => {
                const values = facetValues(result.facets, key);
                if (!values.length) return null;
                const { [key]: _current, ...rest } = filters;
                return (
                  <div key={key} className="space-y-2">
                    <h2 className="text-sm font-semibold text-pk-ink-muted">
                      {groupLabel[key]}
                    </h2>
                    <ul className="flex flex-wrap gap-2">
                      <li>
                        <a
                          href={href(rest)}
                          aria-current={filters[key] ? undefined : "page"}
                          className={cn(
                            chipClass,
                            !filters[key] && activeChipClass,
                          )}
                        >
                          {questions("index.all")}
                        </a>
                      </li>
                      {values.map((value) => (
                        <li key={value.id}>
                          <a
                            href={href({ ...rest, [key]: value.id })}
                            aria-current={
                              filters[key] === value.id ? "page" : undefined
                            }
                            className={cn(
                              chipClass,
                              filters[key] === value.id && activeChipClass,
                            )}
                          >
                            {questions("index.option", {
                              label: valueLabel(key, value.id),
                              count: value.count,
                            })}
                          </a>
                        </li>
                      ))}
                    </ul>
                  </div>
                );
              })}
            </nav>
          </details>
          {cards.length === 0 ? (
            <StatePanel
              kind="empty"
              title={t("emptyTitle")}
              body={t("emptyBody")}
              primaryAction={
                <a href={barePath} className={pkButtonVariants()}>
                  {t("reset")}
                </a>
              }
            />
          ) : (
            <>
              <p className="text-sm text-pk-ink-muted" data-flashcards-count>
                {t("deckCount", {
                  count: cards.length,
                  total: result.deck.total,
                })}
              </p>
              <FlashcardsBoundary locale={locale}>
                <FlashcardDeck
                  locale={locale}
                  cards={cards}
                  label={<OriginalQuestionLabel text={questions("label")} />}
                  nextHref={nextHref}
                  againHref={href(filters, result.deck.page)}
                />
              </FlashcardsBoundary>
            </>
          )}
          <p>
            <Link
              prefetch={false}
              href={prefixLocale(ORIGINAL_QUESTION_INDEX_PATH, locale)}
              className="inline-flex min-h-11 items-center font-medium text-pk-accent-text underline underline-offset-4"
            >
              {t("backToQuestions")}
            </Link>
          </p>
        </>
      )}
    </main>
  );
}

/**
 * Prompt 68: "Practice with flashcards", from the practice index (all
 * questions) and from a question page (that question's topic).
 */
export async function FlashcardsEntry({
  locale,
  topicId,
  className,
}: {
  locale: Locale;
  topicId?: string;
  className?: string;
}) {
  const t = await getTranslations({ locale, namespace: "prepkit.flashcards" });
  const registry = await getTranslations({
    locale,
    namespace: "prepkit.registries",
  });
  return (
    <p className={cn("text-sm", className)} data-flashcards-entry>
      <Link
        prefetch={false}
        href={prefixLocale(
          flashcardsPath(
            topicId ? ({ topic: topicId } as OriginalQuestionFilters) : {},
          ),
          locale,
        )}
        className={pkButtonVariants({ variant: "secondary" })}
      >
        {topicId
          ? t("entryTopic", { topic: registry(`topics.${topicId}`) })
          : t("entryLink")}
      </Link>
    </p>
  );
}
