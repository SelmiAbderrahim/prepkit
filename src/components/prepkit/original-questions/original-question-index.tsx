import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import Link from "next/link";
import { cache } from "react";

import { Breadcrumb } from "@/components/prepkit/breadcrumb";
import { pkButtonVariants } from "@/components/prepkit/button";
import { FlashcardsEntry } from "@/components/prepkit/flashcards/flashcards-page";
import { StatePanel } from "@/components/prepkit/state-panel";
import { JsonLd } from "@/components/seo/json-ld";
import { type Locale, parseLocale, prefixLocale } from "@/lib/i18n/config";
import { prepkitMetadata } from "@/lib/prepkit/metadata";
import { PREPKIT_PATHS } from "@/lib/prepkit/navigation";
import {
  ORIGINAL_QUESTION_FILTER_KEYS,
  ORIGINAL_QUESTION_INDEX_PATH,
  type OriginalQuestionFilterKey,
  type OriginalQuestionFilters,
  type ParsedOriginalQuestionParams,
  hasOriginalQuestionFilters,
  originalQuestionIndexPath,
  originalQuestionPath,
  parseOriginalQuestionParams,
} from "@/lib/prepkit/original-question-index";
import { breadcrumbJsonLd, itemListJsonLd } from "@/lib/seo/jsonld";
import { cn } from "@/lib/utils";
import {
  type OriginalQuestionFacets,
  type OriginalQuestionSummary,
  readOriginalQuestionFacets,
  readOriginalQuestionList,
} from "@/server/prepkit/original-questions";

import { OriginalQuestionLabel, OriginalQuestionLinks } from "./parts";

export type OriginalQuestionIndexProps = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

type Loaded =
  | {
      kind: "ok";
      parsed: ParsedOriginalQuestionParams;
      facets: OriginalQuestionFacets;
      list: Awaited<ReturnType<typeof readOriginalQuestionList>>;
    }
  | { kind: "error"; parsed: ParsedOriginalQuestionParams };

/** One read per request, shared by metadata and the page. */
const loadParsed = cache(async (key: string): Promise<Loaded> => {
  const parsed = JSON.parse(key) as ParsedOriginalQuestionParams;
  try {
    const [facets, list] = await Promise.all([
      readOriginalQuestionFacets(),
      readOriginalQuestionList({ ...parsed.filters, page: parsed.page }),
    ]);
    return { kind: "ok", parsed, facets, list };
  } catch {
    return { kind: "error", parsed };
  }
});
function load(query: Record<string, string | string[] | undefined>) {
  return loadParsed(JSON.stringify(parseOriginalQuestionParams(query)));
}

/**
 * Index of PrepKit original practice questions (content-depth program,
 * 2026-12-09), grouped by topic and then language. Only the unfiltered first
 * page of a non-empty index is an index target; filtered and paged views are
 * `noindex, follow` with the canonical on the unfiltered index.
 */
export async function originalQuestionIndexMetadata({
  params,
  searchParams,
}: OriginalQuestionIndexProps): Promise<Metadata> {
  const locale = parseLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({
    locale,
    namespace: "prepkit.originalQuestions",
  });
  const result = await load(await searchParams);
  const indexable =
    result.kind === "ok" &&
    result.facets.total > 0 &&
    result.parsed.page === 1 &&
    result.parsed.ignored.length === 0 &&
    !hasOriginalQuestionFilters(result.parsed.filters);
  return prepkitMetadata({
    locale,
    path: ORIGINAL_QUESTION_INDEX_PATH,
    title: t("index.metaTitle"),
    description: t("index.metaDescription"),
    visibility: indexable ? "public" : "utility",
  });
}

type Group = {
  topicId: string;
  languages: Array<{
    languageId: string | null;
    items: OriginalQuestionSummary[];
  }>;
};
function grouped(items: readonly OriginalQuestionSummary[]): Group[] {
  const groups: Group[] = [];
  for (const item of items) {
    let group = groups.at(-1);
    if (!group || group.topicId !== item.topicId) {
      group = { topicId: item.topicId, languages: [] };
      groups.push(group);
    }
    let sub = group.languages.at(-1);
    if (!sub || sub.languageId !== item.languageId) {
      sub = { languageId: item.languageId, items: [] };
      group.languages.push(sub);
    }
    sub.items.push(item);
  }
  return groups;
}

const chipClass =
  "inline-flex min-h-11 items-center rounded-full border border-pk-line px-3 text-sm text-pk-ink underline-offset-4 hover:underline";
const activeChipClass =
  "border-pk-accent-text bg-pk-accent-soft font-semibold text-pk-accent-text";

export async function OriginalQuestionIndexPage({
  params,
  searchParams,
}: OriginalQuestionIndexProps) {
  const locale: Locale = parseLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({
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
  const { filters, ignored } = result.parsed;
  const indexPath = prefixLocale(ORIGINAL_QUESTION_INDEX_PATH, locale);
  const difficulty = (id: string) =>
    t("difficultyEstimate", {
      difficulty: registry(`difficultyLevels.${id}`),
    });
  const href = (next: OriginalQuestionFilters, page = 1) =>
    prefixLocale(originalQuestionIndexPath(next, page), locale);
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
  ];
  const valueLabel = (key: OriginalQuestionFilterKey, id: string) =>
    key === "topic"
      ? registry(`topics.${id}`)
      : key === "language"
        ? registry(`languages.${id}`)
        : key === "kind"
          ? t(`kinds.${id}`)
          : registry(`difficultyLevels.${id}`);
  const groupLabel: Record<OriginalQuestionFilterKey, string> = {
    topic: t("chips.topic"),
    language: t("chips.language"),
    kind: t("chips.kind"),
    difficulty: t("chips.difficulty"),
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
  const indexable =
    result.kind === "ok" &&
    result.list.page === 1 &&
    !hasOriginalQuestionFilters(filters) &&
    ignored.length === 0;

  return (
    <main
      id="main-content"
      tabIndex={-1}
      className="mx-auto w-full max-w-pk-content space-y-6 px-4 py-8 outline-none sm:px-6"
    >
      <JsonLd data={breadcrumbJsonLd(crumbs)} />
      {indexable && result.list.items.length ? (
        <JsonLd
          data={itemListJsonLd(
            result.list.items.map((item) => ({
              name: item.titles[locale] ?? item.titles.en ?? item.slug,
              url: prefixLocale(originalQuestionPath(item.slug), locale),
            })),
          )}
        />
      ) : null}
      <Breadcrumb label={directory("breadcrumbs")} items={crumbs} />
      <header className="max-w-pk-prose space-y-3">
        <h1 className="text-2xl font-semibold tracking-tight text-pk-ink">
          {t("index.heading")}
        </h1>
        <p className="text-sm text-pk-ink-muted">{t("index.intro")}</p>
        <OriginalQuestionLabel text={t("label")} />
        {/* Prompt 68: the whole set as flashcards. */}
        {result.kind === "ok" && result.facets.total > 0
          ? await FlashcardsEntry({ locale })
          : null}
      </header>
      {ignored.length ? (
        <p
          role="status"
          className="rounded-pk-lg border border-pk-line bg-pk-sunken p-4 text-sm text-pk-ink"
        >
          {t("index.ignoredNotice")}
        </p>
      ) : null}
      {result.kind === "error" ? (
        <StatePanel
          kind="error"
          live
          title={t("index.errorTitle")}
          body={t("index.errorBody")}
          primaryAction={
            <a href={indexPath} className={pkButtonVariants()}>
              {t("index.retry")}
            </a>
          }
        />
      ) : result.facets.total === 0 ? (
        <StatePanel
          kind="empty"
          title={t("index.emptyTitle")}
          body={t("index.emptyBody")}
          primaryAction={
            <Link
              prefetch={false}
              href={prefixLocale(PREPKIT_PATHS.questions, locale)}
              className={pkButtonVariants()}
            >
              {t("index.emptyAction")}
            </Link>
          }
        />
      ) : (
        <>
          <nav
            aria-labelledby="pk-oq-filters"
            className="space-y-4 rounded-pk-lg border border-pk-line p-4"
          >
            <h2 id="pk-oq-filters" className="text-base font-semibold">
              {t("index.filtersHeading")}
            </h2>
            {ORIGINAL_QUESTION_FILTER_KEYS.map((key) => {
              const values = facetValues(result.facets, key);
              if (!values.length) return null;
              const { [key]: _current, ...rest } = filters;
              return (
                <div key={key} className="space-y-2">
                  <h3 className="text-sm font-semibold text-pk-ink-muted">
                    {groupLabel[key]}
                  </h3>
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
                        {t("index.all")}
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
                          {t("index.option", {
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
          <section aria-labelledby="pk-oq-results" className="space-y-6">
            <p id="pk-oq-results" className="text-sm text-pk-ink-muted">
              {t("index.count", { count: result.list.total })}
            </p>
            {result.list.total === 0 ? (
              <StatePanel
                kind="empty"
                title={t("index.noMatchTitle")}
                body={t("index.noMatchBody")}
                primaryAction={
                  <a href={indexPath} className={pkButtonVariants()}>
                    {t("index.clear")}
                  </a>
                }
              />
            ) : result.list.items.length === 0 ? (
              <StatePanel
                kind="empty"
                title={t("index.pastEndTitle")}
                body={t("index.pastEndBody")}
                primaryAction={
                  <a href={href(filters)} className={pkButtonVariants()}>
                    {t("index.pastEndAction")}
                  </a>
                }
              />
            ) : (
              grouped(result.list.items).map((group) => (
                <section
                  key={group.topicId}
                  aria-labelledby={`pk-oq-topic-${group.topicId}`}
                  className="space-y-3"
                >
                  <h2
                    id={`pk-oq-topic-${group.topicId}`}
                    className="text-lg font-semibold"
                  >
                    {registry(`topics.${group.topicId}`)}
                  </h2>
                  {group.languages.map((sub) => (
                    <div key={sub.languageId ?? "any"} className="space-y-1">
                      <h3 className="text-base font-semibold text-pk-ink-muted">
                        {sub.languageId
                          ? registry(`languages.${sub.languageId}`)
                          : t("index.anyLanguage")}
                      </h3>
                      <OriginalQuestionLinks
                        locale={locale}
                        items={sub.items}
                        difficulty={difficulty}
                      />
                    </div>
                  ))}
                </section>
              ))
            )}
          </section>
          {result.list.pageCount > 1 ? (
            <nav
              aria-label={t("index.pagination.label")}
              className="flex flex-wrap items-center justify-between gap-3"
            >
              {result.list.page > 1 ? (
                <a
                  href={href(filters, result.list.page - 1)}
                  className={pkButtonVariants({ variant: "secondary" })}
                >
                  {t("index.pagination.previous")}
                </a>
              ) : (
                <span />
              )}
              <p className="text-sm text-pk-ink-muted">
                {t("index.pagination.status", {
                  page: result.list.page,
                  count: result.list.pageCount,
                })}
              </p>
              {result.list.page < result.list.pageCount ? (
                <a
                  href={href(filters, result.list.page + 1)}
                  className={pkButtonVariants({ variant: "secondary" })}
                >
                  {t("index.pagination.next")}
                </a>
              ) : (
                <span />
              )}
            </nav>
          ) : null}
        </>
      )}
    </main>
  );
}
