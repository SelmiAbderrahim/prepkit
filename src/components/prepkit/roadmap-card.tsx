import { Route } from "lucide-react";
import { getTranslations } from "next-intl/server";
import Link from "next/link";

import type { ReactNode } from "react";
import { roadmapSummary } from "./derived-roadmap";

import { type Locale, prefixLocale } from "@/lib/i18n/config";
import type { RoadmapHit } from "@/lib/prepkit/directory-search";
import { licenseName } from "@/lib/prepkit/license-labels";
import { cn } from "@/lib/utils";

import { AttributionFooter } from "./attribution-footer";
import { LicenseNotice } from "./notices";

/**
 * One approved roadmap as a directory card (prompt 61 P1.4, P1.6): title
 * link, description, role/topic, step count, origin, and the source and
 * license credit of a derived roadmap. Titles and descriptions stay in
 * their source language; the surrounding labels are localized. The Save
 * leaf is passed in by pages that mount the member client boundary.
 */
export async function RoadmapCard({
  locale,
  roadmap,
  href,
  save,
  headingLevel = 2,
  className,
  noticeOnPage = false,
}: {
  locale: Locale;
  roadmap: RoadmapHit;
  /** Locale-less public path. */
  href: string;
  save?: ReactNode;
  headingLevel?: 2 | 3;
  className?: string;
  /** Prompt 64 P1-5: the page renders `PageLicenses`; link the notice. */
  noticeOnPage?: boolean;
}) {
  const t = await getTranslations({ locale, namespace: "prepkit" });
  // Prompt 70 P3-3: PrepKit's own summary of a derived roadmap is translated.
  const summary = await roadmapSummary(locale, roadmap.description);
  const Heading = `h${headingLevel}` as "h2" | "h3";
  const derived = roadmap.origin === "derived";
  const license = roadmap.license ? licenseName(roadmap.license) : null;
  return (
    <article
      className={cn(
        "flex min-w-0 flex-col gap-3 rounded-pk-lg border border-pk-line bg-pk-surface p-5 shadow-pk-sm sm:p-6",
        className,
      )}
    >
      <div className="flex items-start gap-3">
        <Route
          aria-hidden
          className="mt-1 size-5 shrink-0 text-pk-accent-text"
        />
        <div className="min-w-0 flex-1 space-y-1">
          <Heading className="text-lg font-semibold leading-snug text-pk-ink">
            <Link
              prefetch={false}
              href={prefixLocale(href, locale)}
              // Prompt 70 N-5.2: a 44px tall target on touch screens.
              className="inline-flex min-h-11 items-center break-words underline-offset-4 hover:underline"
              lang="en"
              dir="auto"
            >
              {roadmap.title}
            </Link>
          </Heading>
          <p
            className="line-clamp-3 break-words text-sm text-pk-ink-muted"
            lang={summary.lang}
            dir="auto"
          >
            {summary.text}
          </p>
        </div>
      </div>
      <dl className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-pk-ink-muted">
        <div className="flex gap-1">
          <dt className="font-medium text-pk-ink">{t("roadmaps.card.role")}</dt>
          <dd>{t(`registries.roles.${roadmap.roleId}`)}</dd>
        </div>
        {roadmap.topicId ? (
          <div className="flex gap-1">
            <dt className="font-medium text-pk-ink">
              {t("roadmaps.card.topic")}
            </dt>
            <dd>{t(`registries.topics.${roadmap.topicId}`)}</dd>
          </div>
        ) : null}
        <div className="flex gap-1">
          <dt className="sr-only">{t("detail.facts.steps")}</dt>
          <dd>{t("roadmaps.card.steps", { count: roadmap.stepCount })}</dd>
        </div>
        <div className="flex gap-1">
          <dt className="sr-only">{t("detail.facts.origin")}</dt>
          <dd>
            {t(`detail.facts.originValues.${derived ? "derived" : "original"}`)}
          </dd>
        </div>
        {/* P1-30: a derived roadmap names its license once, in the credit
            line below; an original one has no license to name. */}
        {license && !derived ? (
          <div className="flex gap-1">
            <dt className="sr-only">{t("detail.facts.license")}</dt>
            <dd lang="en">{license}</dd>
          </div>
        ) : null}
      </dl>
      {roadmap.license === "cc-by-sa-4.0" ? (
        <LicenseNotice
          locale={locale}
          variant="share-alike"
          license={roadmap.license}
          work={roadmap.title}
          author={roadmap.attribution.party ?? ""}
        />
      ) : null}
      {derived ? (
        <AttributionFooter
          locale={locale}
          collapsible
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
      {/* Prompt 64 P1-8: every card ends with the same "Details" link
          as a listing card, then Save where the page offers it. */}
      <div className="flex flex-wrap items-center gap-x-3">
        <Link
          prefetch={false}
          href={prefixLocale(href, locale)}
          className="inline-flex min-h-11 min-w-11 items-center text-sm font-medium text-pk-accent-text underline underline-offset-4 hover:no-underline"
          data-roadmap-details
        >
          {t("ui.listing.detailsShort")}
          <span className="sr-only" lang="en" dir="auto">
            : {roadmap.title}
          </span>
        </Link>
        {save ? <div className="ms-auto">{save}</div> : null}
      </div>
    </article>
  );
}
