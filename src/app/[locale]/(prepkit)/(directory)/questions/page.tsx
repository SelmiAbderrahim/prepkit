import { PageLicenses } from "@/components/prepkit/page-licenses";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import Link from "next/link";
import { cache } from "react";

import { pkButtonVariants } from "@/components/prepkit/button";
import { FavoriteToggle } from "@/components/prepkit/detail/favorite-toggle";
import { MemberActionsBoundary } from "@/components/prepkit/detail/member-boundary";
import { SourceLanguageNotice } from "@/components/prepkit/notices";
import { OriginalQuestionLabel } from "@/components/prepkit/original-questions/parts";
import { QuestionCard } from "@/components/prepkit/questions/question-card";
import {
  type QuestionFacets,
  QuestionFilters,
} from "@/components/prepkit/questions/question-filters";
import { RandomQuestion } from "@/components/prepkit/questions/random-question";
import { StatePanel } from "@/components/prepkit/state-panel";
import { JsonLd } from "@/components/seo/json-ld";
import { type Locale, parseLocale, prefixLocale } from "@/lib/i18n/config";
import { prepkitMetadata } from "@/lib/prepkit/metadata";
import { PREPKIT_PATHS } from "@/lib/prepkit/navigation";
import {
  type CatalogQuestion,
  type ParsedQuestionIndexParams,
  hasQuestionFilters,
  parseQuestionIndexParams,
  questionIndexPath,
} from "@/lib/prepkit/question-modes";
import { breadcrumbJsonLd } from "@/lib/seo/jsonld";
import { createTRPCApi } from "@/lib/trpc/server-caller";
import { readOriginalQuestionFacets } from "@/server/prepkit/original-questions";

/**
 * Public question index (prompt 61 P2.3). Server-rendered from approved
 * questions only. Filters are URL parameters, validated and bounded; an
 * unusable value is dropped and the page says so without echoing it. Only
 * the unfiltered first page of a non-empty catalog is an index target:
 * filtered and paged variants are `noindex, follow`, canonical to
 * `/questions`, and disallowed in robots. Question detail pages stay
 * `noindex, follow`, so no ItemList of them is published here.
 */
type Props = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

type Loaded =
  | {
      kind: "ok";
      parsed: ParsedQuestionIndexParams;
      facets: QuestionFacets & { total: number };
      catalog: {
        items: CatalogQuestion[];
        total: number;
        page: number;
        pageSize: number;
        pageCount: number;
      };
    }
  | { kind: "error"; parsed: ParsedQuestionIndexParams };

/** One read per request, shared by metadata and the page. */
const loadParsed = cache(async (key: string): Promise<Loaded> => {
  const parsed = JSON.parse(key) as ParsedQuestionIndexParams;
  try {
    const api = await createTRPCApi();
    const facets = await api.companyQuestions.questionFacets();
    // A company without reviewed question evidence is not a usable filter.
    if (
      parsed.filters.company &&
      !facets.companies.some(
        (company) => company.slug === parsed.filters.company,
      )
    ) {
      const { company: _company, ...rest } = parsed.filters;
      parsed.filters = rest;
      parsed.ignored = [...parsed.ignored, "company"];
    }
    const catalog = await api.companyQuestions.questionCatalog({
      ...parsed.filters,
      page: parsed.page,
    });
    return { kind: "ok", parsed, facets, catalog };
  } catch {
    return { kind: "error", parsed };
  }
});

function load(query: Record<string, string | string[] | undefined>) {
  return loadParsed(JSON.stringify(parseQuestionIndexParams(query)));
}

export async function generateMetadata({
  params,
  searchParams,
}: Props): Promise<Metadata> {
  const locale = parseLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "prepkit.questions" });
  const result = await load(await searchParams);
  const indexable =
    result.kind === "ok" &&
    result.facets.total > 0 &&
    result.parsed.page === 1 &&
    result.parsed.ignored.length === 0 &&
    !hasQuestionFilters(result.parsed.filters);
  return prepkitMetadata({
    locale,
    path: PREPKIT_PATHS.questions,
    title: t("metaTitle"),
    description: t("metaDescription"),
    visibility: indexable ? "public" : "utility",
  });
}

export default async function QuestionIndexPage({
  params,
  searchParams,
}: Props) {
  const locale: Locale = parseLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "prepkit.questions" });
  const oq = await getTranslations({
    locale,
    namespace: "prepkit.originalQuestions",
  });
  const result = await load(await searchParams);
  const { filters, ignored } = result.parsed;
  // Content-depth program (2026-12-09): point to PrepKit's own practice
  // questions while any are published. A read failure hides the block only.
  const practiceTotal = await readOriginalQuestionFacets()
    .then((facets) => facets.total)
    .catch(() => 0);
  const indexPath = prefixLocale(PREPKIT_PATHS.questions, locale);
  const pageHref = (page: number) =>
    prefixLocale(questionIndexPath(filters, page), locale);

  return (
    // Prompt 70 P1-2: this page's leaves read `prepkit.detail.actions` only.
    <MemberActionsBoundary locale={locale} sections={["actions"]}>
      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto w-full max-w-pk-content flex-1 space-y-6 px-4 py-8 outline-none sm:px-6"
      >
        <JsonLd
          data={breadcrumbJsonLd([
            { name: "PrepKit", url: prefixLocale("/", locale) },
            {
              name: t("heading"),
              url: prefixLocale(PREPKIT_PATHS.questions, locale),
            },
          ])}
        />
        <header className="max-w-pk-prose space-y-2">
          <h1 className="text-2xl font-semibold tracking-tight text-pk-ink">
            {t("heading")}
          </h1>
          <p className="text-sm text-pk-ink-muted">{t("intro")}</p>
        </header>
        {practiceTotal > 0 ? (
          <section
            aria-labelledby="pk-question-practice"
            className="max-w-pk-prose space-y-3 rounded-pk-lg border border-pk-line p-4"
          >
            <h2
              id="pk-question-practice"
              className="text-base font-semibold text-pk-ink"
            >
              {oq("questionsIntro.heading")}
            </h2>
            <p className="text-sm text-pk-ink-muted">
              {oq("questionsIntro.body")}
            </p>
            <OriginalQuestionLabel text={oq("label")} />
            <Link
              prefetch={false}
              href={prefixLocale(PREPKIT_PATHS.questionPractice, locale)}
              className={pkButtonVariants({ variant: "secondary" })}
            >
              {oq("questionsIntro.action")}
            </Link>
          </section>
        ) : null}
        {ignored.length ? (
          <p
            role="status"
            className="rounded-pk-lg border border-pk-line bg-pk-sunken p-4 text-sm text-pk-ink"
          >
            {t("ignoredNotice")}
          </p>
        ) : null}
        {result.kind === "error" ? (
          <StatePanel
            kind="error"
            live
            title={t("errorTitle")}
            body={t("errorBody")}
            primaryAction={
              <a href={indexPath} className={pkButtonVariants()}>
                {t("retry")}
              </a>
            }
          />
        ) : result.facets.total === 0 ? (
          <StatePanel
            kind="empty"
            title={t("emptyTitle")}
            body={t("emptyBody")}
            primaryAction={
              <Link
                href={prefixLocale(PREPKIT_PATHS.search, locale)}
                className={pkButtonVariants()}
              >
                {t("emptyAction")}
              </Link>
            }
          />
        ) : (
          <>
            <QuestionFilters
              locale={locale}
              filters={filters}
              facets={result.facets}
            />
            <RandomQuestion
              locale={locale}
              filters={filters}
              labels={{
                action: t("random.action"),
                pending: t("random.pending"),
                resultHeading: t("random.resultHeading"),
                open: t("random.open"),
                practice: t("card.practice"),
                exhaustedTitle: t("random.exhaustedTitle"),
                exhaustedBody: t("random.exhaustedBody"),
                empty: t("random.empty"),
                failed: t("random.failed"),
                memberNote: t("random.memberNote"),
              }}
            />
            <section aria-labelledby="pk-question-list" className="space-y-4">
              <div className="flex flex-col gap-1">
                <h2
                  id="pk-question-list"
                  className="text-base font-semibold text-pk-ink"
                >
                  {t("listHeading")}
                </h2>
                <p className="text-sm text-pk-ink-muted">
                  {t("count", { count: result.catalog.total })}
                </p>
                <SourceLanguageNotice locale={locale} />
              </div>
              {result.catalog.total === 0 ? (
                <StatePanel
                  kind="empty"
                  headingLevel={3}
                  title={t("noMatchTitle")}
                  body={t("noMatchBody")}
                  primaryAction={
                    <Link href={indexPath} className={pkButtonVariants()}>
                      {t("filtersClear")}
                    </Link>
                  }
                />
              ) : result.catalog.items.length === 0 ? (
                <StatePanel
                  kind="empty"
                  headingLevel={3}
                  title={t("pastEndTitle")}
                  body={t("pastEndBody")}
                  primaryAction={
                    <Link href={pageHref(1)} className={pkButtonVariants()}>
                      {t("pastEndAction")}
                    </Link>
                  }
                />
              ) : (
                <>
                  <ul className="grid gap-4 md:grid-cols-2">
                    {result.catalog.items.map((question) => (
                      <li key={question.id} className="flex min-w-0">
                        <QuestionCard
                          locale={locale}
                          noticeOnPage
                          className="w-full"
                          question={question}
                          save={
                            <FavoriteToggle
                              locale={locale}
                              targetType="question"
                              targetId={question.id}
                              title={question.title}
                            />
                          }
                        />
                      </li>
                    ))}
                  </ul>
                  {result.catalog.pageCount > 1 ? (
                    <nav
                      aria-label={t("pagination.label")}
                      className="flex flex-wrap items-center justify-between gap-3"
                    >
                      {/* Plain anchors: same-route search-param navigation
                          can stall in Next 15.5 (prompt 61 Phase 2, D1). */}
                      {result.catalog.page > 1 ? (
                        <a
                          href={pageHref(result.catalog.page - 1)}
                          className={pkButtonVariants({ variant: "secondary" })}
                        >
                          {t("pagination.previous")}
                        </a>
                      ) : (
                        <span />
                      )}
                      <p className="text-sm text-pk-ink-muted">
                        {t("pagination.status", {
                          page: result.catalog.page,
                          count: result.catalog.pageCount,
                        })}
                      </p>
                      {result.catalog.page < result.catalog.pageCount ? (
                        <a
                          href={pageHref(result.catalog.page + 1)}
                          className={pkButtonVariants({ variant: "secondary" })}
                        >
                          {t("pagination.next")}
                        </a>
                      ) : (
                        <span />
                      )}
                    </nav>
                  ) : null}
                </>
              )}
            </section>
            {
              await PageLicenses({
                locale,
                sources: result.catalog.items.map((question) => ({
                  notice: question.attribution.notice,
                  license: question.license,
                  party: question.attribution.party,
                })),
              })
            }
          </>
        )}
      </main>
    </MemberActionsBoundary>
  );
}
