import {
  ArrowRight,
  Github,
  Info,
  KeyRound,
  Monitor,
  Scale,
  Server,
  Star,
  X,
} from "lucide-react";
import { getTranslations } from "next-intl/server";
import Link from "next/link";
import type { ReactNode } from "react";

import { type Locale, prefixLocale } from "@/lib/i18n/config";
import {
  type LandingCompanyPolicy,
  RUBRIC_SCORE_MAX,
  formatLandingDate,
  safeExternalHref,
} from "@/lib/prepkit/landing";
import { legalPath } from "@/lib/prepkit/legal";
import { LICENSE_REGISTRY } from "@/lib/prepkit/registries";
import { PREPKIT_PATHS } from "@/lib/prepkit/shell";
import { cn } from "@/lib/utils";
import type { PublicListing } from "@/server/prepkit/listing-search";
import type { SourceRepository } from "@/server/prepkit/source-repository";

import { listingTypeKeyInPrepkit } from "@/lib/prepkit/taxonomy-labels";
import { AttributionFooter } from "../attribution-footer";
import { InstantSearch } from "../instant-search";
import { PageLicenses } from "../page-licenses";
import { SearchBar } from "../search-bar";
import { PkTag } from "../tag";
import { PolicyChecker } from "./policy-checker";
import { LANDING_CONTAINER } from "./section";

function Tile({
  title,
  line,
  className,
  children,
}: {
  title: string;
  line?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <li
      className={cn(
        "pk-lift group flex min-w-0 flex-col gap-5 rounded-pk-xl border border-pk-line bg-pk-surface p-6 hover:border-pk-line-strong sm:p-7",
        className,
      )}
    >
      <div>
        <h3 className="text-lg font-semibold tracking-tight text-pk-ink">
          {title}
        </h3>
        {line ? <p className="mt-1 text-sm text-pk-ink-muted">{line}</p> : null}
      </div>
      {children}
    </li>
  );
}

/**
 * Five tiles, each a working piece of the product: a scored phrase, the
 * live directory search with real listings, the company AI-rule checker,
 * the source repository and the key path. Listing attribution sits behind
 * an ⓘ popover per card, and one visible line under the cards names the
 * sources and licenses and links to the attribution page.
 */
export async function BentoSection({
  locale,
  listings,
  total,
  policies,
  repository,
}: {
  locale: Locale;
  listings: readonly PublicListing[];
  total: number;
  policies: readonly LandingCompanyPolicy[];
  repository: SourceRepository | null;
}) {
  const t = await getTranslations({ locale, namespace: "prepkit.landing" });
  const p = await getTranslations({ locale, namespace: "prepkit" });
  const i = await getTranslations({ locale, namespace: "prepkit.interview" });
  const number = new Intl.NumberFormat(locale);
  const cards = await Promise.all(
    listings.slice(0, 3).map(async (item) => ({
      ...item,
      credit: await AttributionFooter({
        locale,
        source: {
          ...item.attribution,
          license: item.license,
          sourceRepo: item.sourceRepo,
          sourceCommit: item.sourceCommit,
          lastSynced: item.lastSynced,
        },
        compact: true,
        noticeOnPage: true,
      }),
    })),
  );
  const parties = [...new Set(cards.map((item) => item.attribution.party))];
  // Original PrepKit listings carry no source license; leave them out
  // rather than passing null to Intl.ListFormat, which throws.
  const licenses = [
    ...new Set(
      cards
        .map(
          (item) =>
            LICENSE_REGISTRY.find((entry) => entry.id === item.license)
              ?.displayName ?? item.license,
        )
        .filter((value): value is string => !!value),
    ),
  ];
  const list = (items: string[]) =>
    new Intl.ListFormat(locale, { type: "conjunction" }).format(items);
  const repoHref = repository ? safeExternalHref(repository.url) : null;

  return (
    <section
      id="pk-landing-features"
      aria-labelledby="pk-landing-features-heading"
      className="pk-section"
    >
      <div className={LANDING_CONTAINER}>
        <h2
          id="pk-landing-features-heading"
          className="pk-display max-w-2xl text-pk-h2-sm text-pk-ink lg:text-pk-h2"
        >
          {t("bento.title")}
        </h2>
        <ul className="mt-10 grid gap-4 lg:grid-cols-6">
          {/* Directory: live search plus three real cards. */}
          <Tile title={t("bento.directory.title")} className="lg:col-span-4">
            <InstantSearch>
              <SearchBar
                locale={locale}
                id="pk-landing-search"
                label={t("hero.searchLabel")}
                required
              />
            </InstantSearch>
            {cards.length > 0 ? (
              <>
                <ul className="grid gap-3 sm:grid-cols-3">
                  {cards.map((item) => (
                    <li
                      key={item.id}
                      className="relative flex min-w-0 flex-col gap-3 rounded-pk-lg border border-pk-line bg-pk-sunken p-4"
                    >
                      <Link
                        prefetch={false}
                        href={prefixLocale(`/listings/${item.slug}`, locale)}
                        className="line-clamp-2 min-h-11 pe-8 text-sm font-medium leading-snug text-pk-ink underline-offset-4 hover:underline"
                        lang="en"
                        dir="auto"
                      >
                        {item.title}
                      </Link>
                      <span className="mt-auto flex flex-wrap gap-1.5">
                        <PkTag tone="accent">
                          {p(listingTypeKeyInPrepkit(item.type))}
                        </PkTag>
                        {/* Prompt 62 P1-23: an unknown level is not a badge. */}
                        {item.difficulty !== "unknown" ? (
                          <PkTag>
                            {p(
                              `registries.difficultyLevels.${item.difficulty}`,
                            )}
                          </PkTag>
                        ) : null}
                        {item.priceModel === "free" ? (
                          <PkTag>{p("ui.listing.price.free")}</PkTag>
                        ) : null}
                      </span>
                      <button
                        type="button"
                        popoverTarget={`pk-src-${item.id}`}
                        className="absolute end-1.5 top-1.5 inline-flex size-11 items-center justify-center rounded-full text-pk-ink-faint transition-colors hover:text-pk-ink"
                      >
                        <Info aria-hidden className="size-4" />
                        <span className="sr-only">
                          {t("bento.directory.sourceFor", {
                            title: item.title,
                          })}
                        </span>
                      </button>
                      <div
                        id={`pk-src-${item.id}`}
                        popover="auto"
                        className="pk-popover"
                      >
                        <p
                          className="mb-2 text-sm font-medium text-pk-ink"
                          lang="en"
                          dir="auto"
                        >
                          {item.title}
                        </p>
                        {item.credit}
                      </div>
                    </li>
                  ))}
                </ul>
                <p
                  className="flex flex-wrap items-center gap-x-2 text-pk-xs text-pk-ink-faint"
                  data-attribution-line
                >
                  <Scale aria-hidden className="size-3.5" />
                  <span>
                    {t("bento.directory.sources", {
                      parties: list(parties),
                      licenses: list(licenses),
                    })}
                  </span>
                  <Link
                    prefetch={false}
                    href={prefixLocale(legalPath("attribution"), locale)}
                    className="inline-flex min-h-11 items-center text-pk-ink-muted underline underline-offset-4 hover:text-pk-ink"
                  >
                    {t("openSource.attributionLink")}
                  </Link>
                </p>
              </>
            ) : null}
            {total > 0 ? (
              <Link
                prefetch={false}
                href={prefixLocale(PREPKIT_PATHS.search, locale)}
                className="-mt-3 inline-flex min-h-11 items-center gap-1.5 self-start text-sm font-medium text-pk-accent-text underline-offset-4 hover:underline"
              >
                {t("directory.all", { count: total })}
                <ArrowRight aria-hidden className="size-4 rtl:rotate-180" />
              </Link>
            ) : null}
          </Tile>

          {/* Grading: a quoted phrase and the score it earned. */}
          <Tile
            title={t("bento.grading.title")}
            line={t("bento.grading.line")}
            className="lg:col-span-2"
          >
            <div className="pk-play my-auto flex flex-col gap-3">
              <p className="rounded-pk-lg border border-pk-line bg-pk-sunken p-4 text-sm leading-relaxed text-pk-ink-muted">
                …
                <mark className="pk-hl text-pk-ink group-hover:[animation:pk-sweep_600ms_var(--pk-ease-out)_both]">
                  {t("demo.quote2")}
                </mark>
                …
              </p>
              <span
                aria-hidden
                className="ms-6 h-5 w-px bg-gradient-to-b from-pk-accent to-pk-accent/0"
              />
              <p className="flex items-center justify-between rounded-pk-lg border border-pk-accent/30 bg-pk-accent-soft px-4 py-3 text-sm">
                <span className="font-medium text-pk-ink">
                  {i("rubric.correctness")}
                </span>
                <span className="font-pk-mono tabular-nums text-pk-accent-text">
                  {t("demo.score", {
                    score: number.format(3),
                    max: number.format(RUBRIC_SCORE_MAX),
                  })}
                </span>
              </p>
            </div>
          </Tile>

          {/* Company AI rules. */}
          {policies.length > 0 ? (
            <Tile title={t("bento.rules.title")} className="lg:col-span-2">
              <PolicyChecker
                rows={policies.map((row) => ({
                  name: row.name,
                  status: row.status,
                  sourceHref: safeExternalHref(row.sourceUrl),
                  // P1-31: the policy's own date and PrepKit's check date
                  // are different facts, so each carries its label.
                  sourceDated: row.sourceUrl
                    ? row.sourceDate
                      ? p("ui.aiPolicy.sourceDate", {
                          date: formatLandingDate(locale, row.sourceDate) ?? "",
                        })
                      : p("ui.aiPolicy.noSourceDate")
                    : null,
                  lastChecked: row.lastChecked
                    ? p("ui.aiPolicy.lastChecked", {
                        date: formatLandingDate(locale, row.lastChecked) ?? "",
                      })
                    : null,
                  stale: row.stale,
                }))}
                labels={{
                  input: t("bento.rules.input"),
                  placeholder: t("bento.rules.placeholder", {
                    example: policies[0]?.name ?? "",
                  }),
                  none: t("bento.rules.none"),
                  source: p("ui.aiPolicy.viewSource"),
                  stale: p("companies.policy.stale"),
                  status: {
                    yes: p("companies.allowsAI.yes"),
                    some_rounds: p("companies.allowsAI.some_rounds"),
                    no: p("companies.allowsAI.no"),
                    unknown: p("companies.allowsAI.unknown"),
                  },
                }}
              />
              <p
                className="mt-auto text-pk-xs text-pk-ink-faint"
                data-legal-placement="ai-policy"
              >
                {p("companies.policy.confirmWithRecruiter")}{" "}
                <Link
                  prefetch={false}
                  href={prefixLocale(legalPath("ai-policy"), locale)}
                  className="inline-flex min-h-11 items-center text-pk-ink-muted underline underline-offset-4 hover:text-pk-ink"
                >
                  {t("policies.methodology")}
                </Link>
              </p>
            </Tile>
          ) : null}

          {/* Bring your own key: the path the key takes. */}
          <Tile
            title={t("practice.key.title")}
            line={t("bento.byok.line")}
            className="lg:col-span-2"
          >
            <div
              aria-hidden
              className="mt-auto grid grid-cols-[auto_1fr_auto] items-center gap-2 text-pk-xs text-pk-ink-muted"
            >
              <span className="flex flex-col items-center gap-1.5">
                <span className="flex size-11 items-center justify-center rounded-pk-lg border border-pk-line bg-pk-sunken text-pk-ink">
                  <Monitor className="size-5" />
                </span>
                {t("bento.byok.browser")}
              </span>
              <span className="relative mb-5 h-px bg-pk-accent/50">
                <span className="pk-byok-dot absolute -top-[3px] start-0 size-[7px] rounded-full bg-pk-accent" />
                <KeyRound className="absolute -top-2 start-1/2 size-4 -translate-x-1/2 text-pk-accent-text rtl:translate-x-1/2" />
              </span>
              <span className="flex flex-col items-center gap-1.5">
                <span className="flex size-11 items-center justify-center rounded-pk-lg border border-pk-accent/40 bg-pk-accent-soft font-medium text-pk-accent-text">
                  OR
                </span>
                <span lang="en">{t("bento.byok.provider")}</span>
              </span>
              <span className="col-span-3 mt-2 flex items-center justify-center gap-2 rounded-pk border border-dashed border-pk-line px-3 py-2 text-pk-ink-faint">
                <Server className="size-4" />
                {t("bento.byok.server")}
                <X className="size-4 text-pk-danger" />
              </span>
            </div>
            <Link
              prefetch={false}
              href={prefixLocale(legalPath("byok"), locale)}
              className="inline-flex min-h-11 items-center gap-1 text-sm text-pk-accent-text underline-offset-4 hover:underline"
            >
              {t("practice.key.link")}
            </Link>
          </Tile>

          {/* Open source: a repository card. */}
          <Tile title={t("bento.openSource.title")} className="lg:col-span-2">
            <div className="my-auto rounded-pk-lg border border-pk-line bg-pk-sunken p-4">
              <p className="flex items-center gap-2 text-sm font-medium text-pk-ink">
                <Github aria-hidden className="size-4" />
                <span dir="ltr">{repository?.github ?? "PrepKit"}</span>
              </p>
              <p className="mt-3 flex flex-wrap items-center gap-2 text-pk-xs text-pk-ink-muted">
                <PkTag>AGPL-3.0</PkTag>
                {repository?.stars ? (
                  <span className="inline-flex items-center gap-1">
                    <Star aria-hidden className="size-3.5" />
                    <span dir="ltr" className="tabular-nums">
                      {number.format(repository.stars)}
                    </span>
                    <span className="sr-only">
                      {t("trust.stars", { count: repository.stars })}
                    </span>
                  </span>
                ) : null}
              </p>
            </div>
            <a
              href={repoHref ?? prefixLocale(legalPath("open-source"), locale)}
              {...(repoHref
                ? { target: "_blank", rel: "noopener noreferrer" }
                : {})}
              className="inline-flex min-h-11 items-center gap-1 text-sm text-pk-accent-text underline-offset-4 hover:underline"
            >
              {repoHref ? t("openSource.repoCta") : t("bento.openSource.cta")}
              <ArrowRight aria-hidden className="size-4 rtl:rotate-180" />
            </a>
          </Tile>
        </ul>
        <div className="mt-8">
          {
            await PageLicenses({
              locale,
              sources: cards.map((item) => ({
                notice: item.attribution.notice,
                license: item.license,
                party: item.attribution.party,
              })),
            })
          }
        </div>
      </div>
    </section>
  );
}
