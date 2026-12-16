import { LazyFavoriteToggle } from "@/components/prepkit/detail/lazy-favorite-toggle";
import { PageLicenses } from "@/components/prepkit/page-licenses";
import { roadmapNoticeSource } from "@/lib/prepkit/license-notices";
import { TRPCError } from "@trpc/server";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import Link from "next/link";
import { permanentRedirect, redirect } from "next/navigation";
import type { ReactNode } from "react";

import { RememberSearch } from "@/components/prepkit/account/remember-search";
import { ActiveSearchFilters } from "@/components/prepkit/active-search-filters";
import { pkButtonVariants } from "@/components/prepkit/button";
import { MemberActionsBoundary } from "@/components/prepkit/detail/member-boundary";
import { EmptyState } from "@/components/prepkit/empty-state";
import {
  FacetFilterRail,
  type FacetRow,
  facetValueLabel,
  visibleFacetGroups,
} from "@/components/prepkit/facet-filter-rail";
import { ResultsAnnouncer } from "@/components/prepkit/facet-form-enhancer";
import { FilterPanel, FilterTrigger } from "@/components/prepkit/filter-panel";
import {
  type ListingCardData,
  listingCardLabels,
  listingCardModel,
  listingCardNotice,
} from "@/components/prepkit/listing-card";
import { ListingCardList } from "@/components/prepkit/listing-card-list";
import { RoadmapCard } from "@/components/prepkit/roadmap-card";
import { PendingRegion } from "@/components/prepkit/route-progress";
import { SearchBar } from "@/components/prepkit/search-bar";
import { SearchPagination } from "@/components/prepkit/search-pagination";
import { SearchSort } from "@/components/prepkit/search-sort";
import { StatePanel } from "@/components/prepkit/state-panel";
import { JsonLd } from "@/components/seo/json-ld";
import { type Locale, parseLocale, prefixLocale } from "@/lib/i18n/config";
import {
  type DirectoryKind,
  ROADMAP_FILTER_KEYS,
  type RoadmapHit,
  parseDirectoryKind,
  roadmapPath,
  unsupportedRoadmapFilters,
} from "@/lib/prepkit/directory-search";
import { guideTarget } from "@/lib/prepkit/guide/entry";
import {
  SEARCH_POPULAR_QUERY_IDS,
  exampleQueryHref,
} from "@/lib/prepkit/landing";
import {
  type ListingData,
  SEARCH_FACET_MAX_VALUES,
  SEARCH_MAX_PAGE,
} from "@/lib/prepkit/listings";
import { prepkitMetadata } from "@/lib/prepkit/metadata";
import {
  SEARCH_SORTS,
  type SearchSortId,
  facetValuesOf,
} from "@/lib/prepkit/navigation";
import {
  CATEGORY_IDS,
  DIFFICULTY_LEVEL_IDS,
  LISTING_TYPE_IDS,
  PROGRAMMING_LANGUAGE_IDS,
  ROLE_IDS,
  TOPIC_IDS,
} from "@/lib/prepkit/registries";
import { suggestSearchQuery } from "@/lib/prepkit/search-synonyms";
import {
  PREPKIT_PATHS,
  SEARCH_FILTER_KEYS,
  SEARCH_QUERY_MAX_LENGTH,
  type SearchFilterKey,
  type SearchParamsInput,
  searchHref,
} from "@/lib/prepkit/shell";
import { breadcrumbJsonLd } from "@/lib/seo/jsonld";
import { createTRPCApi } from "@/lib/trpc/server-caller";

type Props = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

const ALLOWED: Record<SearchFilterKey, readonly string[]> = {
  type: LISTING_TYPE_IDS,
  category: CATEGORY_IDS,
  // Prompt 64 P1-8: one subject parameter; category ids are topics too.
  topic: [...new Set([...TOPIC_IDS, ...CATEGORY_IDS])],
  role: ROLE_IDS,
  difficulty: DIFFICULTY_LEVEL_IDS,
  price: ["free", "freemium", "paid"],
  language: PROGRAMMING_LANGUAGE_IDS,
  company: [],
};

const CURSOR_PATTERN = /^[A-Za-z0-9_-]{1,2000}$/;
const FACET_VALUE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function all(value: string | string[] | undefined): string[] {
  return value === undefined ? [] : Array.isArray(value) ? value : [value];
}

/** Unknown filter values are dropped rather than rejected. */
function readSearch(raw: Record<string, string | string[] | undefined>): {
  current: SearchParamsInput;
  cursor: string | undefined;
  kind: DirectoryKind;
  pageClamped: boolean;
} {
  const current: SearchParamsInput = {};
  const q = first(raw.q)?.trim().slice(0, SEARCH_QUERY_MAX_LENGTH);
  if (q) current.q = q;
  for (const key of SEARCH_FILTER_KEYS) {
    if (key === "category") continue;
    // The retired `category=` name is read as `topic=` (the page redirects).
    const given =
      key === "topic"
        ? [...all(raw.topic), ...all(raw.category)]
        : all(raw[key]);
    const values = [
      ...new Set(
        given.filter((value) =>
          key === "company"
            ? FACET_VALUE.test(value) && value.length <= 80
            : ALLOWED[key].includes(value),
        ),
      ),
    ]
      .sort()
      .slice(0, SEARCH_FACET_MAX_VALUES);
    if (values.length) current[key] = values;
  }
  const sort = first(raw.sort);
  if (sort && (SEARCH_SORTS as readonly string[]).includes(sort))
    current.sort = sort;
  const page = Number(first(raw.page));
  // Prompt 70 P1-5: a page past SEARCH_MAX_PAGE reads as the last one the
  // search serves; the page then moves the URL there with a 307.
  if (Number.isInteger(page) && page > 1)
    current.page = Math.min(page, SEARCH_MAX_PAGE);
  const pageClamped = Number.isInteger(page) && page > SEARCH_MAX_PAGE;
  const cursor = first(raw.cursor);
  return {
    current,
    cursor:
      !current.page && cursor && CURSOR_PATTERN.test(cursor)
        ? cursor
        : undefined,
    kind: parseDirectoryKind(raw.kind),
    pageClamped,
  };
}

/** The listing criteria (query and facets), without sort or page. */
function criteria(current: SearchParamsInput): SearchParamsInput {
  const out: SearchParamsInput = { q: current.q };
  for (const key of SEARCH_FILTER_KEYS) out[key] = current[key];
  return out;
}

/** A `/search` URL in the roadmap entity kind (prompt 61 P1.6). */
/** Prompt 64 P1-8: Save on every search card, roadmaps included. */
function roadmapSave(locale: Locale, roadmap: { id: string; title: string }) {
  return (
    <LazyFavoriteToggle
      locale={locale}
      targetType="roadmap"
      targetId={roadmap.id}
      title={roadmap.title}
    />
  );
}

function roadmapSearchHref(locale: Locale, params: SearchParamsInput): string {
  const href = searchHref(locale, params);
  return `${href}${href.includes("?") ? "&" : "?"}kind=roadmap`;
}

type RoadmapSearchResult = { items: RoadmapHit[]; total: number };

/** Role and topic map to roadmap columns; nothing else is sent. */
async function runRoadmapSearch(
  current: SearchParamsInput,
  limit?: number,
): Promise<{ kind: "ok"; result: RoadmapSearchResult } | { kind: "error" }> {
  try {
    const api = await createTRPCApi();
    const result = (await api.roadmaps.search({
      query: current.q ?? "",
      ...(facetValuesOf(current, "role")[0]
        ? { roleId: facetValuesOf(current, "role")[0] }
        : {}),
      ...(facetValuesOf(current, "topic")[0]
        ? { topicId: facetValuesOf(current, "topic")[0] }
        : {}),
      ...(limit ? { limit } : {}),
    })) as unknown as RoadmapSearchResult;
    if (!result || !Array.isArray(result.items)) return { kind: "error" };
    return { kind: "ok", result };
  } catch {
    return { kind: "error" };
  }
}

/** Facets that read as a subject on their own ("Python", "Backend engineer"). */
const SUBJECT_FACETS = ["role", "topic", "language", "category"] as const;

/**
 * When the only criterion is one subject facet, the page is about that
 * subject: "Frontend engineer interview prep resources", not "Search".
 */
async function subjectName(
  locale: Locale,
  current: SearchParamsInput,
): Promise<string | null> {
  const keys = SEARCH_FILTER_KEYS.filter(
    (key) => facetValuesOf(current, key).length,
  );
  const key = keys[0];
  const values = key ? facetValuesOf(current, key) : [];
  const value = values.length === 1 ? values[0] : undefined;
  if (current.q || keys.length !== 1 || !key || !value) return null;
  if (!(SUBJECT_FACETS as readonly string[]).includes(key)) return null;
  const t = await getTranslations({ locale, namespace: "prepkit" });
  return facetValueLabel(
    t as unknown as Parameters<typeof facetValueLabel>[0],
    key,
    value,
  );
}

/** Prompt 70 P2-7: the query as shown in the tab title, at most 60 characters. */
export function searchTitleQuery(query: string): string {
  const text = query.replace(/\s+/g, " ").trim();
  return text.length > 60 ? `${text.slice(0, 59).trimEnd()}…` : text;
}

export async function generateMetadata({
  params,
  searchParams,
}: Props): Promise<Metadata> {
  const { locale: raw } = await params;
  const locale = parseLocale(raw);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "prepkit.search" });
  const { current } = readSearch(await searchParams);
  const subject = await subjectName(locale, current);
  return prepkitMetadata({
    locale,
    path: PREPKIT_PATHS.search,
    // Prompt 70 P2-7: the tab names the query (escaped by the metadata
    // renderer, shortened to a readable length); the page stays noindex.
    title: current.q
      ? t("metaTitleQuery", { query: searchTitleQuery(current.q) })
      : subject
        ? t("headingSubject", { name: subject })
        : t("metaTitle"),
    description: subject
      ? t("metaDescriptionSubject", { name: subject })
      : t("metaDescription"),
    visibility: "utility",
  });
}

type SearchResult = {
  items: Array<
    Pick<
      ListingData,
      "title" | "description" | "url" | "type" | "difficulty" | "sponsored"
    > & {
      id?: string;
      slug: string;
      featured?: boolean;
      priceModel: string;
      disclosure: string | null;
      tags: string[];
      license: string | null;
      sourceRepo: string | null;
      sourceCommit: string | null;
      lastSynced: string | null;
      attribution: ListingData["attribution"];
      editorialSummaries?: Record<string, string> | null;
    }
  >;
  facets: FacetRow[];
  facetCounts: FacetRow[];
  total: number;
  nextCursor: string | null;
  revision: string;
  page: number | null;
  pageCount: number;
  pageSize: number;
  synonyms: string[];
};

/** Listing search input from the URL state (facet lists, sort, page). */
function searchInput(current: SearchParamsInput, cursor: string | undefined) {
  const input: Record<string, unknown> = { query: current.q ?? "" };
  for (const key of SEARCH_FILTER_KEYS) {
    const values = facetValuesOf(current, key);
    if (values.length) input[key] = values;
  }
  if (current.sort) input.sort = current.sort;
  if (cursor) input.cursor = cursor;
  // Prompt 70 P1-4: no revision pin. A page number always serves the
  // current results for that number.
  else input.page = current.page ?? 1;
  return input;
}

async function runSearch(
  current: SearchParamsInput,
  cursor: string | undefined,
): Promise<
  { kind: "ok"; result: SearchResult } | { kind: "stale" } | { kind: "error" }
> {
  try {
    const api = await createTRPCApi();
    const result = (await api.listings.search(
      searchInput(current, cursor),
    )) as unknown as SearchResult;
    return { kind: "ok", result };
  } catch (error) {
    if (
      cursor &&
      error instanceof TRPCError &&
      (error.code === "CONFLICT" || error.code === "BAD_REQUEST")
    ) {
      return { kind: "stale" };
    }
    return { kind: "error" };
  }
}

export default async function SearchPage({ params, searchParams }: Props) {
  const { locale: raw } = await params;
  const locale: Locale = parseLocale(raw);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "prepkit.search" });
  const u = await getTranslations({ locale, namespace: "prepkit.ui.filters" });
  const topics = await getTranslations({
    locale,
    namespace: "prepkit.registries.topics",
  });
  const shell = await getTranslations({
    locale,
    namespace: "prepkit.shell.footer",
  });
  const rawParams = await searchParams;
  const { current, cursor, kind, pageClamped } = readSearch(rawParams);
  // Prompt 70 P1-1: facet groups shown in full (`?more=<group>`).
  const expanded = all(rawParams.more).filter((key) =>
    (SEARCH_FILTER_KEYS as readonly string[]).includes(key),
  );
  // Prompt 64 P1-8: `category=` is the retired name of `topic=`; old links
  // move permanently to the one parameter, keeping every other choice.
  if (rawParams.category !== undefined)
    permanentRedirect(
      kind === "roadmap"
        ? roadmapSearchHref(locale, current)
        : searchHref(locale, current),
    );
  if (kind === "roadmap") return RoadmapSearchView({ locale, current });
  // A text query also looks for matching roadmaps, so "roadmap" (or any
  // roadmap title) reveals the roadmap kind instead of zero listings.
  const [outcome, subject, roadmapMatches] = await Promise.all([
    runSearch(current, cursor),
    subjectName(locale, current),
    current.q && !cursor
      ? runRoadmapSearch({ q: current.q }, 3)
      : Promise.resolve(null),
  ]);
  const activeCount = SEARCH_FILTER_KEYS.reduce(
    (sum, key) => sum + facetValuesOf(current, key).length,
    0,
  );
  const hasCriteria = Boolean(current.q || activeCount);
  // Restart: same query, filters and sort, first page.
  const restartHref = searchHref(locale, {
    ...criteria(current),
    sort: current.sort,
  });
  const result = outcome.kind === "ok" ? outcome.result : null;
  const facets = result?.facetCounts ?? result?.facets ?? [];
  const total = result?.total ?? 0;
  // Active filters keep the rail and the phone drawer even with zero
  // results, so a visitor can loosen them where they set them. Groups that
  // cannot narrow the results are left out (P1-23), so the rail may be empty.
  const showFilters =
    visibleFacetGroups(current, facets, total).length > 0 || activeCount > 0;
  const keep: Record<string, string | string[]> = {};
  for (const key of SEARCH_FILTER_KEYS) {
    const values = facetValuesOf(current, key);
    if (values.length) keep[key] = values;
  }
  if (current.sort) keep.sort = current.sort;
  const number = new Intl.NumberFormat(locale);
  const page = result?.page ?? 1;
  const start = result ? (page - 1) * result.pageSize + 1 : 0;
  const end = result ? start + result.items.length - 1 : 0;
  const range = result?.items.length
    ? t("showingRange", {
        start: number.format(start),
        end: number.format(end),
        total: result.total,
      })
    : t("resultCount", { count: result?.total ?? 0 });
  const outOfRange = Boolean(
    result && !result.items.length && result.total > 0,
  );
  // Prompt 70 P1-5: a page past the last one moves to the last page (307:
  // the page count changes with the catalog). Nothing has streamed yet, so
  // this is a real HTTP redirect.
  if ((outOfRange || pageClamped) && result) {
    const href = searchHref(locale, {
      ...criteria(current),
      sort: current.sort,
      page: Math.min(result.pageCount, current.page ?? 1),
    });
    redirect(href);
  }
  const suggestion =
    result && result.total === 0 && current.q
      ? suggestSearchQuery(current.q)
      : null;
  // Prompt 70 P2-6: no result in this set has a difficulty, so the
  // difficulty sorts cannot order it (unknown levels always sort last).
  const difficultyUnset =
    Boolean(result) &&
    total > 0 &&
    facetValuesOf(current, "difficulty").length === 0 &&
    !facets.some(
      (row) =>
        row.facet === "difficulty" && row.value !== "unknown" && row.count > 0,
    );
  const difficultySortIgnored =
    difficultyUnset &&
    (current.sort === "difficulty_asc" || current.sort === "difficulty_desc");
  const sortLabels = {
    label: t("sortLabel"),
    apply: t("sortApply"),
    relevance: t("sortRelevance"),
    newest: t("sortNewest"),
    checked: t("sortChecked"),
    difficulty_asc: t("sortDifficultyAsc"),
    difficulty_desc: t("sortDifficultyDesc"),
    free_first: t("sortFreeFirst"),
  } satisfies Record<SearchSortId | "label" | "apply", string>;

  return (
    <main
      id="main-content"
      tabIndex={-1}
      className="mx-auto w-full max-w-pk-content flex-1 px-4 py-6 outline-none sm:px-6 sm:py-8"
    >
      <JsonLd
        data={breadcrumbJsonLd([
          { name: "PrepKit", url: prefixLocale("/", locale) },
          { name: t("heading"), url: prefixLocale("/search", locale) },
        ])}
      />
      <RememberSearch href={hasCriteria ? restartHref : null} />
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold tracking-tight text-pk-ink">
          {current.q
            ? t("headingQuery", { query: current.q })
            : subject
              ? t("headingSubject", { name: subject })
              : t("heading")}
        </h1>
        <p className="max-w-pk-prose text-sm text-pk-ink-muted">{t("intro")}</p>
      </div>
      <div {...guideTarget("search.field")}>
        <SearchBar
          locale={locale}
          id="pk-search-page"
          size="lg"
          defaultValue={current.q ?? ""}
          keep={keep}
          label={t("refineLabel")}
          className="mt-5"
        />
      </div>
      <div
        className={
          showFilters
            ? "mt-6 grid gap-6 lg:grid-cols-[16rem_minmax(0,1fr)]"
            : "mt-6"
        }
      >
        {showFilters ? (
          // Prompt 70 P1-1: one rail, a sidebar from lg and a sheet below.
          <aside {...guideTarget("search.filters")}>
            <FilterPanel
              id="pk-filters"
              title={u("title")}
              description={u("description")}
              closeLabel={u("close")}
            >
              <FacetFilterRail
                locale={locale}
                current={current}
                facets={facets}
                total={total}
                idPrefix="pk-rail"
                expanded={expanded}
              />
            </FilterPanel>
          </aside>
        ) : null}
        <section
          aria-labelledby="pk-results-heading"
          className="flex min-w-0 flex-col gap-4"
          {...guideTarget("search.results")}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2
              id="pk-results-heading"
              className="text-base font-semibold text-pk-ink"
              data-pk-result-range
            >
              {outcome.kind === "ok" ? range : t("resultsHeading")}
            </h2>
            <SearchSort
              locale={locale}
              current={current}
              labels={sortLabels}
              unavailable={
                difficultyUnset
                  ? {
                      sorts: ["difficulty_asc", "difficulty_desc"],
                      reason: t("sortDifficultyUnavailable"),
                    }
                  : undefined
              }
            />
            {showFilters ? (
              <FilterTrigger
                id="pk-filters"
                guide
                label={
                  activeCount > 0
                    ? u("openWithCount", { count: activeCount })
                    : u("open")
                }
              />
            ) : null}
          </div>
          {outcome.kind === "ok" ? <ResultsAnnouncer text={range} /> : null}
          {difficultySortIgnored ? (
            <p
              role="status"
              className="text-sm text-pk-ink-muted"
              data-pk-sort-ignored
            >
              {t("sortDifficultyIgnored")}
            </p>
          ) : null}
          <ActiveSearchFilters locale={locale} current={current} />
          <KindSwitch
            locale={locale}
            current={criteria(current)}
            kind="listing"
            labels={{
              label: t("kind.label"),
              listing: t("kind.listing"),
              roadmap: t("kind.roadmap"),
            }}
          />
          {roadmapMatches?.kind === "ok" &&
          roadmapMatches.result.items.length > 0 ? (
            <section
              aria-labelledby="pk-roadmap-matches"
              className="flex flex-col gap-3 rounded-pk-lg border border-pk-line bg-pk-sunken p-4"
            >
              <h3
                id="pk-roadmap-matches"
                className="text-sm font-semibold text-pk-ink"
              >
                {t("roadmapMatches", { query: current.q ?? "" })}
              </h3>
              {
                await MemberActionsBoundary({
                  locale,
                  // Save toggles only (prompt 70 P1-2, P1-1).
                  sections: ["actions"],
                  actionGroups: ["favorite", "states"],
                  children: (
                    <ul className="grid gap-3 md:grid-cols-2">
                      {roadmapMatches.result.items.map((roadmap) => (
                        <li key={roadmap.id} className="flex min-w-0">
                          <RoadmapCard
                            locale={locale}
                            noticeOnPage
                            className="w-full"
                            headingLevel={3}
                            roadmap={roadmap}
                            href={roadmapPath(roadmap.slug)}
                            save={roadmapSave(locale, roadmap)}
                          />
                        </li>
                      ))}
                    </ul>
                  ),
                })
              }
              <a
                rel="nofollow"
                href={roadmapSearchHref(locale, { q: current.q })}
                className="inline-flex min-h-11 min-w-11 items-center text-sm font-medium text-pk-accent-text underline underline-offset-4"
              >
                {t("roadmapMatchesAll", {
                  count: roadmapMatches.result.total,
                })}
              </a>
            </section>
          ) : null}
          {result ? (
            <>
              {hasCriteria && !current.page && !cursor ? null : null}
              {hasCriteria && result.total === 0 ? null : null}
              {suggestion ? (
                <p className="text-sm text-pk-ink" data-pk-did-you-mean>
                  {t.rich("didYouMean", {
                    suggestion: suggestion,
                    link: (chunks) => (
                      <a
                        rel="nofollow"
                        href={searchHref(locale, {
                          ...criteria(current),
                          q: suggestion,
                          sort: current.sort,
                        })}
                        className="inline-flex min-h-11 items-center font-medium text-pk-accent-text underline underline-offset-4"
                      >
                        {chunks}
                      </a>
                    ),
                  })}
                </p>
              ) : null}
              {outOfRange ? (
                <StatePanel
                  kind="recovery"
                  title={t("outOfRangeTitle")}
                  body={t("outOfRangeBody", {
                    pages: result.pageCount,
                  })}
                  primaryAction={
                    <a
                      rel="nofollow"
                      href={searchHref(locale, {
                        ...criteria(current),
                        sort: current.sort,
                        page: result.pageCount,
                      })}
                      className={pkButtonVariants()}
                    >
                      {t("lastPage")}
                    </a>
                  }
                />
              ) : result.items.length === 0 ? (
                <EmptyState
                  icon="search"
                  title={
                    activeCount > 0
                      ? t("emptyTitle")
                      : current.q
                        ? t("emptyQueryTitle", { query: current.q })
                        : t("emptyCatalogTitle")
                  }
                  description={
                    activeCount > 0
                      ? t("emptyBody")
                      : current.q
                        ? t("emptyQueryBody")
                        : t("emptyCatalogBody")
                  }
                  secondaryAction={
                    hasCriteria ? (
                      <ul
                        aria-label={t("popularLabel")}
                        className="flex flex-wrap gap-2"
                      >
                        {SEARCH_POPULAR_QUERY_IDS.map((id) => ({
                          id,
                          href: exampleQueryHref(locale, id),
                          // Prompt 62 P1-25: no licensed Grind 75 record exists,
                          // so the chips use queries with a strong top result.
                          label:
                            id === "dynamicProgramming"
                              ? topics("dynamic-programming")
                              : t(`popular.${id}`),
                        })).map((query) => (
                          <li key={query.id}>
                            <a
                              href={query.href}
                              className={pkButtonVariants({
                                variant: "secondary",
                              })}
                            >
                              {query.label}
                            </a>
                          </li>
                        ))}
                      </ul>
                    ) : undefined
                  }
                  action={
                    activeCount > 0 ? (
                      <a
                        rel="nofollow"
                        href={searchHref(locale, {
                          q: current.q,
                          sort: current.sort,
                        })}
                        className={pkButtonVariants()}
                      >
                        {u("clear")}
                      </a>
                    ) : current.q ? (
                      <Link
                        href={searchHref(locale, {})}
                        className={pkButtonVariants()}
                      >
                        {t("browseAll")}
                      </Link>
                    ) : (
                      // Nothing is published yet: offer the one useful step.
                      <Link
                        href={prefixLocale("/submit", locale)}
                        className={pkButtonVariants()}
                      >
                        {shell("submit")}
                      </Link>
                    )
                  }
                />
              ) : (
                await MemberActionsBoundary({
                  locale,
                  // Save toggles only (prompt 70 P1-2, P1-1).
                  sections: ["actions"],
                  actionGroups: ["favorite", "states"],
                  children: (
                    <PendingRegion>
                      {await SearchResultCards({ locale, items: result.items })}
                    </PendingRegion>
                  ),
                })
              )}
              {cursor ? (
                // A legacy cursor link (before numbered pages) keeps working.
                <nav
                  aria-label={t("paginationLabel")}
                  className="flex flex-col gap-3 sm:flex-row"
                >
                  <a
                    rel="nofollow"
                    href={restartHref}
                    className={pkButtonVariants({ variant: "secondary" })}
                  >
                    {t("firstPage")}
                  </a>
                  {result.nextCursor ? (
                    <a
                      rel="nofollow"
                      href={`${restartHref}${restartHref.includes("?") ? "&" : "?"}cursor=${encodeURIComponent(result.nextCursor)}`}
                      className={pkButtonVariants()}
                    >
                      {t("nextPage")}
                    </a>
                  ) : null}
                </nav>
              ) : (
                <SearchPagination
                  locale={locale}
                  current={current}
                  page={page}
                  pageCount={result.pageCount}
                  labels={{
                    nav: t("paginationLabel"),
                    previous: t("previousPage"),
                    next: t("nextPageShort"),
                    page: (target) =>
                      t("pageLabel", { page: number.format(target) }),
                  }}
                />
              )}
            </>
          ) : outcome.kind === "stale" ? (
            <StatePanel
              kind="recovery"
              live
              title={t("staleTitle")}
              body={t("staleBody")}
              primaryAction={
                <a
                  rel="nofollow"
                  href={restartHref}
                  className={pkButtonVariants()}
                >
                  {t("restart")}
                </a>
              }
            />
          ) : (
            <StatePanel
              kind="error"
              live
              title={t("errorTitle")}
              body={t("errorBody")}
              primaryAction={
                <a
                  rel="nofollow"
                  href={
                    cursor
                      ? `${restartHref}${restartHref.includes("?") ? "&" : "?"}cursor=${encodeURIComponent(cursor)}`
                      : searchHref(locale, current)
                  }
                  className={pkButtonVariants()}
                >
                  {t("retry")}
                </a>
              }
            />
          )}
        </section>
      </div>
      {
        await PageLicenses({
          locale,
          sources: [
            ...(roadmapMatches?.kind === "ok"
              ? roadmapMatches.result.items.map(roadmapNoticeSource)
              : []),
            ...(result?.items ?? []).map((item) => ({
              notice: item.attribution.notice,
              license: item.license,
              party: item.attribution.party,
            })),
          ],
        })
      }
    </main>
  );
}

/** Resources and roadmaps are separate kinds; each link keeps the query. */
function KindSwitch({
  locale,
  current,
  kind,
  labels,
}: {
  locale: Locale;
  current: SearchParamsInput;
  kind: DirectoryKind;
  labels: { label: string; listing: string; roadmap: string };
}) {
  const links = [
    { id: "listing" as const, href: searchHref(locale, current) },
    { id: "roadmap" as const, href: roadmapSearchHref(locale, current) },
  ];
  return (
    <nav aria-label={labels.label}>
      <ul className="flex flex-wrap gap-2">
        {links.map((link) => (
          <li key={link.id}>
            <a
              rel="nofollow"
              href={link.href}
              aria-current={link.id === kind ? "page" : undefined}
              className={
                link.id === kind
                  ? "inline-flex min-h-11 items-center rounded-pk border border-pk-accent bg-pk-accent-soft px-3 text-sm font-medium text-pk-accent-text"
                  : "inline-flex min-h-11 items-center rounded-pk border border-pk-line bg-pk-surface px-3 text-sm text-pk-ink hover:border-pk-line-strong"
              }
            >
              {labels[link.id]}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/**
 * The roadmap entity kind (prompt 61 P1.6): approved roadmaps from the
 * roadmap search, never listing rows. Role and topic apply; every other
 * listing facet is named as not applied, with a link that removes it.
 */
async function RoadmapSearchView({
  locale,
  current,
}: {
  locale: Locale;
  current: SearchParamsInput;
}) {
  const t = await getTranslations({ locale, namespace: "prepkit.search" });
  const u = await getTranslations({ locale, namespace: "prepkit.ui.filters" });
  const unsupported = unsupportedRoadmapFilters(current);
  // Only single-valued role/topic apply; anything else is named below.
  const supported: SearchParamsInput = { q: current.q };
  for (const key of ROADMAP_FILTER_KEYS)
    if (!unsupported.includes(key) && facetValuesOf(current, key).length)
      supported[key] = facetValuesOf(current, key);
  const outcome = await runRoadmapSearch(supported);
  // Sorting and numbered pages are listing features; the roadmap kind lists
  // every match in title order and says so instead of ignoring them.
  const ignoredOrder = Boolean(
    (current.sort && current.sort !== "relevance") || current.page,
  );
  const restartHref = roadmapSearchHref(locale, supported);
  const keep: Record<string, string | string[]> = { kind: "roadmap" };
  for (const key of ROADMAP_FILTER_KEYS) {
    const values = facetValuesOf(supported, key);
    if (values.length) keep[key] = values;
  }
  const filtered = ROADMAP_FILTER_KEYS.some(
    (key) => facetValuesOf(supported, key).length,
  );
  return (
    <main
      id="main-content"
      tabIndex={-1}
      className="mx-auto w-full max-w-pk-content flex-1 px-4 py-6 outline-none sm:px-6 sm:py-8"
    >
      <JsonLd
        data={breadcrumbJsonLd([
          { name: "PrepKit", url: prefixLocale("/", locale) },
          { name: t("heading"), url: prefixLocale("/search", locale) },
        ])}
      />
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold tracking-tight text-pk-ink">
          {current.q
            ? t("headingQuery", { query: current.q })
            : t("roadmapHeading")}
        </h1>
        <p className="max-w-pk-prose text-sm text-pk-ink-muted">
          {t("roadmapIntro")}
        </p>
      </div>
      <div {...guideTarget("search.field")}>
        <SearchBar
          locale={locale}
          id="pk-search-page"
          size="lg"
          defaultValue={current.q ?? ""}
          keep={keep}
          label={t("refineLabel")}
          className="mt-5"
        />
      </div>
      <section
        aria-labelledby="pk-results-heading"
        className="mt-6 flex min-w-0 flex-col gap-4"
      >
        <h2
          id="pk-results-heading"
          className="text-base font-semibold text-pk-ink"
        >
          {t("resultsHeading")}
        </h2>
        <KindSwitch
          locale={locale}
          current={current}
          kind="roadmap"
          labels={{
            label: t("kind.label"),
            listing: t("kind.listing"),
            roadmap: t("kind.roadmap"),
          }}
        />
        {unsupported.length ? (
          <p
            role="note"
            className="flex flex-wrap items-center gap-x-2 rounded-pk border border-pk-line bg-pk-sunken p-3 text-sm text-pk-ink"
          >
            <span>
              {t("kind.unsupportedFilters", {
                filters: unsupported
                  .map((key) => u(`groups.${key}`))
                  .join(", "),
              })}
            </span>
            <a
              rel="nofollow"
              href={restartHref}
              className="inline-flex min-h-11 min-w-11 items-center font-medium text-pk-accent-text underline underline-offset-4"
            >
              {t("kind.removeUnsupported")}
            </a>
          </p>
        ) : null}
        {ignoredOrder ? (
          <p
            role="note"
            className="flex flex-wrap items-center gap-x-2 rounded-pk border border-pk-line bg-pk-sunken p-3 text-sm text-pk-ink"
            data-pk-roadmap-order-note
          >
            <span>{t("kind.unsupportedOrder")}</span>
            <a
              rel="nofollow"
              href={restartHref}
              className="inline-flex min-h-11 min-w-11 items-center font-medium text-pk-accent-text underline underline-offset-4"
            >
              {t("kind.removeUnsupported")}
            </a>
          </p>
        ) : null}
        {outcome.kind === "ok" ? (
          <>
            <p role="status" className="text-sm text-pk-ink-muted">
              {t("roadmapCount", { count: outcome.result.total })}
            </p>
            {current.q || filtered ? null : null}
            {(current.q || filtered) && outcome.result.total === 0
              ? null
              : null}
            {outcome.result.items.length === 0 ? (
              <EmptyState
                icon="roadmap"
                title={t("roadmapEmptyTitle")}
                description={t("roadmapEmptyBody")}
                action={
                  <Link
                    href={prefixLocale(PREPKIT_PATHS.roadmaps, locale)}
                    className={pkButtonVariants()}
                  >
                    {t("roadmapBrowseAll")}
                  </Link>
                }
              />
            ) : (
              await MemberActionsBoundary({
                locale,
                children: (
                  <ul className="grid gap-4 md:grid-cols-2">
                    {outcome.result.items.map((roadmap) => (
                      <li key={roadmap.id} className="flex min-w-0">
                        <RoadmapCard
                          locale={locale}
                          noticeOnPage
                          className="w-full"
                          headingLevel={3}
                          roadmap={roadmap}
                          href={roadmapPath(roadmap.slug)}
                          save={roadmapSave(locale, roadmap)}
                        />
                      </li>
                    ))}
                  </ul>
                ),
              })
            )}
          </>
        ) : (
          <StatePanel
            kind="error"
            live
            title={t("errorTitle")}
            body={t("errorBody")}
            primaryAction={
              <a
                rel="nofollow"
                href={restartHref}
                className={pkButtonVariants()}
              >
                {t("retry")}
              </a>
            }
          />
        )}
      </section>
      {
        await PageLicenses({
          locale,
          sources:
            outcome.kind === "ok"
              ? outcome.result.items.map(roadmapNoticeSource)
              : [],
        })
      }
    </main>
  );
}

/**
 * Prompt 70 P1-1 (budget): the result cards as one client list fed with
 * compact, already localized card models (`listingCardModel`), so the
 * flight payload carries data rather than an element tree per card.
 */
async function SearchResultCards({
  locale,
  items,
}: {
  locale: Locale;
  items: SearchResult["items"];
}) {
  const t = (await getTranslations({
    locale,
    namespace: "prepkit",
  })) as unknown as Parameters<typeof listingCardModel>[0];
  const listings: ListingCardData[] = items.map((item) => ({
    ...(item.id ? { id: item.id } : {}),
    slug: item.slug,
    title: item.title,
    description: item.description,
    url: item.url,
    type: item.type,
    difficulty: item.difficulty,
    priceModel: item.priceModel,
    sponsored: item.sponsored,
    featured: item.featured,
    disclosure: item.disclosure,
    tags: item.tags,
    editorialSummaries: item.editorialSummaries,
    attribution: {
      license: item.license,
      sourceRepo: item.sourceRepo,
      sourceUrl: item.attribution.sourceUrl,
      party: item.attribution.party,
      sourceCommit: item.sourceCommit,
      lastSynced: item.lastSynced,
      modificationNote: item.attribution.modificationNote,
      notice: item.attribution.notice,
    },
  }));
  const notices: Record<string, ReactNode> = {};
  listings.forEach((listing, index) => {
    const notice = listingCardNotice(locale, listing);
    if (notice) notices[`pk-r${index + 1}`] = notice;
  });
  return (
    <ListingCardList
      locale={locale}
      labels={{
        ...listingCardLabels(
          t,
          locale,
          listings.map((listing) => listing.attribution.license),
        ),
        opensOriginalId: "pk-opens-original",
      }}
      notices={notices}
      models={listings.map((listing, index) =>
        listingCardModel(t, locale, listing, {
          titleId: `pk-r${index + 1}`,
          detailHref: `/${locale}/listings/${listing.slug}`,
          showBookmark: true,
          noticeOnPage: true,
        }),
      )}
    />
  );
}
