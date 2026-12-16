import {
  ArrowRight,
  BadgeCheck,
  CalendarCheck,
  ChevronDown,
} from "lucide-react";
import { getTranslations } from "next-intl/server";
import Link from "next/link";
import type { ReactNode } from "react";

import { type Locale, prefixLocale } from "@/lib/i18n/config";
import { legalPath } from "@/lib/prepkit/legal";
import type { AboutSection } from "@/lib/prepkit/roadmap-timeline";
import type { PublicRoadmapNode } from "@/server/prepkit/roadmaps";

import { AttributionFooter } from "./attribution-footer";
import { Breadcrumb } from "./breadcrumb";
import type { KeyFact } from "./detail/detail-parts";
import { FavoriteToggle } from "./detail/favorite-toggle";
import { ReportEntry } from "./detail/report-entry";
import { ContinueButton, PathChips } from "./detail/roadmap-progress";
import { LicenseNotice } from "./notices";

/**
 * Prompt 66: the server pieces around the guided timeline, shared by the
 * role directory page and the standalone roadmap page. Every count, sum and
 * date is computed by the caller from data; nothing here estimates.
 */

export type HeroChips = {
  steps: number;
  /** Sum of step estimates; null when any step lacks one (chip omitted). */
  hours: number | null;
  /** True only when every linked resource is free and openly licensed. */
  openSources: boolean;
  /** `editorial.reviewedAt`; null for pages without a review date. */
  reviewedAt: string | null;
  /**
   * Prompt 68: steps and hours of the starter track, shown while the
   * starter path is active. Null without a starter track.
   */
  starter?: { steps: number; hours: number | null } | null;
};

const chipClass =
  "inline-flex min-h-8 items-center gap-1.5 rounded-full border border-pk-line bg-pk-surface px-3 py-1 text-sm font-medium text-pk-ink [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-pk-ink-muted";

export async function RoadmapHero({
  locale,
  crumbs,
  crumbLabel,
  eyebrow,
  title,
  titleLang,
  summary,
  summaryLang,
  summaryExtra,
  chips,
  favorite,
  practice,
}: {
  locale: Locale;
  crumbs: { name: string; url: string; lang?: string }[];
  crumbLabel: string;
  eyebrow: string;
  title: string;
  /** "en" when the H1 is a source-language roadmap title. */
  titleLang?: "en";
  summary: string;
  summaryLang?: "en";
  /** Localized text after the summary (e.g. the no-endorsement line). */
  summaryExtra?: string;
  chips: HeroChips;
  favorite: { targetId: string; title: string };
  /** The roadmap practice link, where the page has one today. */
  practice?: ReactNode;
}) {
  const t = await getTranslations({
    locale,
    namespace: "prepkit.detail.timeline",
  });
  const date = chips.reviewedAt
    ? new Intl.DateTimeFormat(locale, {
        dateStyle: "medium",
        timeZone: "UTC",
      }).format(new Date(chips.reviewedAt))
    : null;
  return (
    <header className="space-y-5" data-roadmap-hero>
      <Breadcrumb className="-ms-1.5" label={crumbLabel} items={crumbs} />
      <p className="text-sm font-medium text-pk-ink-muted">{eyebrow}</p>
      <h1
        className="text-[2rem] font-bold leading-[1.15] tracking-tight text-pk-ink sm:text-[2.5rem]"
        {...(titleLang ? { lang: titleLang, dir: "auto" } : {})}
      >
        {title}
      </h1>
      <p
        data-directory-answer
        className="max-w-[44rem] text-lg leading-relaxed text-pk-ink-muted"
      >
        <span {...(summaryLang ? { lang: summaryLang, dir: "auto" } : {})}>
          {summary}
        </span>
        {summaryExtra ? <> {summaryExtra}</> : null}
      </p>
      <ul
        className="flex flex-wrap gap-2"
        aria-label={t("facts")}
        data-hero-chips
      >
        <PathChips
          className={chipClass}
          full={{
            steps: t("chipSteps", { count: chips.steps }),
            hours:
              chips.hours !== null
                ? t("chipHours", { hours: chips.hours })
                : null,
          }}
          starter={
            chips.starter?.steps
              ? {
                  steps: t("chipSteps", { count: chips.starter.steps }),
                  hours:
                    chips.starter.hours !== null
                      ? t("chipHours", { hours: chips.starter.hours })
                      : null,
                }
              : null
          }
        />
        {chips.openSources ? (
          <li className={chipClass} data-chip="sources">
            <BadgeCheck aria-hidden />
            {t("chipSources")}
          </li>
        ) : null}
        {chips.reviewedAt && date ? (
          <li className={chipClass} data-chip="reviewed">
            <CalendarCheck aria-hidden />
            <span>
              {t("chipReviewedLabel")}{" "}
              <time dateTime={chips.reviewedAt}>{date}</time>
            </span>
          </li>
        ) : null}
      </ul>
      <div className="flex flex-col gap-3 pt-1 sm:flex-row sm:flex-wrap sm:items-start">
        <ContinueButton />
        <FavoriteToggle
          locale={locale}
          targetType="roadmap"
          targetId={favorite.targetId}
          title={favorite.title}
          variant="outline"
          labels={{ save: t("saveRoadmap"), saved: t("savedRoadmap") }}
        />
        {practice}
      </div>
    </header>
  );
}

/**
 * Prompt 66 5.1: "About this roadmap", one collapsible section that merges
 * the editorial sections, the generated reading paragraphs and the key
 * facts. Its text is in the HTML while closed.
 */
export async function RoadmapAbout({
  locale,
  sections,
  facts,
}: {
  locale: Locale;
  sections: AboutSection[];
  facts: KeyFact[];
}) {
  const t = await getTranslations({
    locale,
    namespace: "prepkit.detail.timeline",
  });
  const keyFacts = await getTranslations({
    locale,
    namespace: "prepkit.detail.sections",
  });
  if (!sections.length && !facts.length) return null;
  return (
    <section data-roadmap-about>
      <details className="group rounded-pk-lg border border-pk-line bg-pk-surface">
        <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 rounded-pk-lg px-5 py-4 [&::-webkit-details-marker]:hidden">
          <h2 className="text-2xl font-semibold tracking-tight text-pk-ink">
            {t("about")}
          </h2>
          <ChevronDown
            aria-hidden
            className="size-5 shrink-0 text-pk-ink-muted transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none"
          />
        </summary>
        <div className="max-w-pk-prose space-y-8 px-5 pb-6 pt-1">
          {sections.map((section) => (
            <div key={section.heading} className="space-y-3">
              <h3 className="text-lg font-semibold text-pk-ink">
                {section.heading}
              </h3>
              {section.bodies.map((body) => (
                <p
                  key={body.text}
                  className="leading-relaxed text-pk-ink"
                  {...(body.marker
                    ? { [`data-reading-${body.marker}`]: "" }
                    : {})}
                >
                  {body.text}
                </p>
              ))}
            </div>
          ))}
          {facts.length ? (
            <div className="space-y-3">
              <h3 id="key-facts" className="text-lg font-semibold text-pk-ink">
                {keyFacts("keyFacts")}
              </h3>
              <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[max-content_1fr]">
                {facts.map((fact) => (
                  <div key={fact.label} className="contents">
                    <dt className="font-medium text-pk-ink">{fact.label}</dt>
                    <dd className="min-w-0 break-words text-pk-ink-muted">
                      {fact.value}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
          ) : null}
        </div>
      </details>
    </section>
  );
}

/** Prompt 66 5.3: FAQ as an accordion, first item open, answers in HTML. */
export function FaqAccordion({
  heading,
  faqs,
}: {
  heading: string;
  faqs: { question: string; answer: string }[];
}) {
  if (!faqs.length) return null;
  return (
    <section
      aria-labelledby="roadmap-faq"
      className="space-y-4"
      data-roadmap-faq
    >
      <h2
        id="roadmap-faq"
        className="text-2xl font-semibold tracking-tight text-pk-ink"
      >
        {heading}
      </h2>
      <div className="divide-y divide-pk-line rounded-pk-lg border border-pk-line bg-pk-surface">
        {faqs.map((faq, index) => (
          <details key={faq.question} open={index === 0} className="group">
            <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 px-5 py-4 [&::-webkit-details-marker]:hidden">
              <h3 className="text-base font-semibold text-pk-ink">
                {faq.question}
              </h3>
              <ChevronDown
                aria-hidden
                className="size-5 shrink-0 text-pk-ink-muted transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none"
              />
            </summary>
            <p className="max-w-pk-prose px-5 pb-5 leading-relaxed text-pk-ink">
              {faq.answer}
            </p>
          </details>
        ))}
      </div>
    </section>
  );
}

/** Prompt 66 5.4: related pages as cards in a labelled nav. */
export function RelatedRoadmaps({
  heading,
  items,
  all,
}: {
  heading: string;
  items: { href: string; title: string; kind: string }[];
  all: { href: string; label: string };
}) {
  return (
    <nav
      aria-labelledby="roadmap-related"
      className="space-y-4"
      data-roadmap-related
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2
          id="roadmap-related"
          className="text-2xl font-semibold tracking-tight text-pk-ink"
        >
          {heading}
        </h2>
        <Link
          prefetch={false}
          href={all.href}
          className="inline-flex min-h-11 items-center text-sm font-medium text-pk-accent-text underline underline-offset-4 hover:no-underline"
        >
          {all.label}
        </Link>
      </div>
      {items.length ? (
        <ul className="grid gap-3 sm:grid-cols-2">
          {items.map((item) => (
            <li key={item.href} className="flex">
              <Link
                prefetch={false}
                href={item.href}
                className="group flex min-h-16 w-full items-center gap-3 rounded-pk-lg border border-pk-line bg-pk-surface px-5 py-4 hover:border-pk-line-strong hover:bg-pk-sunken"
              >
                <span className="min-w-0 flex-1">
                  <span className="block text-[13px] text-pk-ink-muted">
                    {item.kind}
                  </span>
                  <span className="block font-semibold text-pk-ink">
                    {item.title}
                  </span>
                </span>
                <ArrowRight
                  aria-hidden
                  className="size-4 shrink-0 text-pk-ink-muted rtl:-scale-x-100"
                />
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
    </nav>
  );
}

/**
 * Prompt 66 5.6: the quiet last row, same targets and parameters as
 * before: the prefilled copyright form and the inline report entry.
 */
export async function RoadmapLegalRow({
  locale,
  targetId,
  title,
  sourceLink = false,
}: {
  locale: Locale;
  targetId: string;
  title: string;
  /** A jump link to the "Source and license" section on this page. */
  sourceLink?: boolean;
}) {
  const legal = await getTranslations({ locale, namespace: "prepkit.legal" });
  const attribution = await getTranslations({
    locale,
    namespace: "prepkit.attribution",
  });
  return (
    <div
      className="flex flex-wrap items-start gap-x-6 gap-y-1 border-t border-pk-line pt-6 text-sm text-pk-ink-muted"
      data-legal-row
      data-legal-placement="roadmap"
    >
      <a
        className="inline-flex min-h-11 min-w-11 items-center underline underline-offset-4 hover:text-pk-ink"
        href={`${prefixLocale(legalPath("takedown"), locale)}?targetType=roadmap&targetId=${targetId}`}
      >
        {legal("ui.copyright")}
      </a>
      <ReportEntry
        locale={locale}
        targetType="roadmap"
        targetId={targetId}
        title={title}
        inline
      />
      {sourceLink ? (
        <a
          className="inline-flex min-h-11 min-w-11 items-center underline underline-offset-4 hover:text-pk-ink"
          href="#source-and-license"
        >
          {attribution("sourceAndLicense")}
        </a>
      ) : null}
    </div>
  );
}

/** The source and license section renders for derived or share-alike roadmaps. */
export function hasSourceSection(roadmap: {
  origin: string;
  license: string | null;
}) {
  return roadmap.origin === "derived" || roadmap.license === "cc-by-sa-4.0";
}

type SourceRoadmap = {
  title: string;
  license: string | null;
  origin: string;
  sourceRepo: string | null;
  sourceCommit: string | null;
  lastSynced: string | null;
  attribution: {
    party?: string | null;
    sourceUrl?: string | null;
    modificationNote?: string | null;
    notice?: string | null;
  };
};

/**
 * Prompt 66 licensing contract: a derived roadmap's source and license in
 * its own identifiable, never-collapsed section, with the share-alike
 * notice shown once.
 */
export async function RoadmapSourceSection({
  locale,
  roadmap,
  noticeOnPage = false,
  licenseLink,
}: {
  locale: Locale;
  roadmap: SourceRoadmap;
  noticeOnPage?: boolean;
  /** The license deed link the standalone page has always shown. */
  licenseLink?: { href: string; name: string };
}) {
  if (!hasSourceSection(roadmap)) return null;
  const attribution = await getTranslations({
    locale,
    namespace: "prepkit.attribution",
  });
  return (
    <section
      id="source-and-license"
      aria-labelledby="roadmap-source"
      className="scroll-mt-24 space-y-4"
      data-roadmap-source
    >
      <h2
        id="roadmap-source"
        className="text-2xl font-semibold tracking-tight text-pk-ink"
      >
        {attribution("sourceAndLicense")}
      </h2>
      <div className="space-y-4" lang="en" dir="auto">
        {roadmap.license === "cc-by-sa-4.0" ? (
          <LicenseNotice
            locale={locale}
            variant="share-alike"
            license={roadmap.license}
            work={roadmap.title}
            author={roadmap.attribution.party ?? ""}
          />
        ) : null}
        {licenseLink ? (
          <p>
            <a
              href={licenseLink.href}
              rel="license noopener noreferrer"
              target="_blank"
              lang="en"
              className="inline-flex min-h-11 items-center font-medium text-pk-ink underline underline-offset-4 hover:text-pk-accent-text"
            >
              {licenseLink.name}
            </a>
          </p>
        ) : null}
        {roadmap.origin === "derived" ? (
          <AttributionFooter
            locale={locale}
            noticeOnPage={noticeOnPage}
            source={{
              license: roadmap.license,
              sourceRepo: roadmap.sourceRepo,
              sourceCommit: roadmap.sourceCommit,
              lastSynced: roadmap.lastSynced,
              sourceUrl: roadmap.attribution.sourceUrl ?? "",
              party: roadmap.attribution.party ?? "",
              modificationNote: roadmap.attribution.modificationNote,
              notice: roadmap.attribution.notice,
            }}
          />
        ) : null}
      </div>
    </section>
  );
}

/** Every linked resource of a roadmap tree (root, groups and steps). */
export function roadmapResources(root: PublicRoadmapNode) {
  const out: PublicRoadmapNode["resources"] = [];
  const visit = (node: PublicRoadmapNode) => {
    out.push(...node.resources);
    for (const child of node.children) visit(child);
  };
  visit(root);
  return out;
}
