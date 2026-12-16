import { getTranslations } from "next-intl/server";
import Link from "next/link";

import { pkButtonVariants } from "@/components/prepkit/button";
import { EmptyState } from "@/components/prepkit/empty-state";
import { StatePanel } from "@/components/prepkit/state-panel";
import { type Locale, prefixLocale } from "@/lib/i18n/config";
import { pickContinueTarget } from "@/lib/prepkit/member-area";
import { PREPKIT_PATHS } from "@/lib/prepkit/shell";
import { itemKindLabelKey } from "@/lib/prepkit/taxonomy-labels";
import { createTRPCApi } from "@/lib/trpc/server-caller";

import { isFeatureOn } from "@/lib/prepkit/features";
import { companyPageSlugs, roadmapPagePaths } from "./company-links";
import { HistorySessionItem, sessionHref } from "./history-session";
import {
  SectionError,
  formatMemberDate,
  memberLinkClass,
  savedItemHref,
} from "./shared";

type Api = Awaited<ReturnType<typeof createTRPCApi>>;
type Overview = Awaited<ReturnType<Api["account"]["overview"]>>;

async function readOverview(): Promise<Overview | null> {
  try {
    return await (await createTRPCApi()).account.overview();
  } catch {
    return null;
  }
}

export function ProgressBar({ value, max }: { value: number; max: number }) {
  const pct = max > 0 ? Math.min(100, Math.round((value / max) * 100)) : 0;
  return (
    <span
      aria-hidden
      className="block h-1.5 w-full overflow-hidden rounded-full bg-pk-sunken"
    >
      <span
        className="block h-full rounded-full bg-pk-accent"
        style={{ width: `${pct}%` }}
      />
    </span>
  );
}

/**
 * Dashboard body: saved items, roadmap progress, and recent practice, all
 * read on the server for the session member. A failed read shows a reload
 * action instead of an empty list, so the page never claims data is gone.
 */
export async function DashboardSections({
  locale,
}: {
  locale: Locale;
}) {
  const [t, ti, overview] = await Promise.all([
    getTranslations({ locale, namespace: "prepkit.member.dashboard" }),
    getTranslations({ locale, namespace: "prepkit.interview" }),
    readOverview(),
  ]);
  // Prompt 62 P1-24: item-kind labels come from the shared taxonomy map.
  const tk = await getTranslations({ locale });
  const memberHref = prefixLocale(PREPKIT_PATHS.member, locale);
  const searchHref = prefixLocale(PREPKIT_PATHS.search, locale);
  const practiceHref = prefixLocale(
    `${PREPKIT_PATHS.member}/interviews`,
    locale,
  );

  const companyPages = overview?.saved.some(
    (item) => item.targetType === "company",
  )
    ? await companyPageSlugs()
    : null;

  if (!overview) {
    return (
      <SectionError
        headingLevel={2}
        title={t("loadErrorTitle")}
        body={t("loadErrorBody")}
        retryLabel={t("retry")}
        retryHref={memberHref}
      />
    );
  }

  const savedTotal = Object.values(overview.totals).reduce((a, b) => a + b, 0);
  if (
    savedTotal === 0 &&
    overview.progress.length === 0 &&
    overview.interviews.length === 0
  ) {
    return (
      <StatePanel
        kind="empty"
        title={t("firstUseTitle")}
        body={t("firstUseBody")}
        primaryAction={
          // Prompt 67 M.4: a new member's first step is a specific job.
          isFeatureOn("targetedPrep") ? (
            <Link
              href={prefixLocale(`${PREPKIT_PATHS.member}/jobs/new`, locale)}
              className={pkButtonVariants()}
              data-first-run="job"
            >
              {t("prepareJob")}
            </Link>
          ) : (
            <Link href={searchHref} className={pkButtonVariants()}>
              {t("searchTitle")}
            </Link>
          )
        }
        secondaryAction={
          isFeatureOn("targetedPrep") ? (
            <Link
              href={searchHref}
              className={pkButtonVariants({ variant: "secondary" })}
            >
              {t("searchTitle")}
            </Link>
          ) : (
            <Link
              href={practiceHref}
              className={pkButtonVariants({ variant: "secondary" })}
            >
              {t("practiceTitle")}
            </Link>
          )
        }
      />
    );
  }

  const next = pickContinueTarget(overview);
  const nextWhen = next ? formatMemberDate(locale, next.at) : null;
  const nextRoadmapPath =
    next?.kind === "roadmap"
      ? (await roadmapPagePaths())?.get(next.slug)
      : undefined;

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      {/* Prompt 61 P4.6: one precise link back into the newest work. */}
      <section
        aria-labelledby="pk-dash-continue"
        className="flex flex-col gap-3 rounded-pk-lg border border-pk-line bg-pk-surface p-5 shadow-pk-sm lg:col-span-2"
        data-pk-continue={next?.kind ?? "empty"}
      >
        <h2
          id="pk-dash-continue"
          className="text-base font-semibold text-pk-ink"
        >
          {t("continueHeading")}
        </h2>
        {next ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 flex-col gap-0.5">
              <p className="text-sm text-pk-ink-muted">
                {next.kind === "roadmap"
                  ? t("continueRoadmap")
                  : next.status === "active"
                    ? t("continueActive")
                    : t("continueReport")}
              </p>
              <p
                className="break-words font-medium text-pk-ink"
                lang={
                  next.kind === "roadmap" || next.question ? "en" : undefined
                }
                dir={
                  next.kind === "roadmap" || next.question ? "auto" : undefined
                }
              >
                {next.kind === "roadmap"
                  ? next.title
                  : (next.question?.title ??
                    ti(`modes.${next.mode}` as "modes.technical"))}
              </p>
              <p className="text-sm text-pk-ink-muted">
                {next.kind === "roadmap"
                  ? t("progressSteps", {
                      completed: next.completed,
                      total: next.total,
                    })
                  : null}
                {next.kind === "roadmap" && nextWhen ? " · " : null}
                {nextWhen ? t("continueWhen", { date: nextWhen }) : null}
              </p>
            </div>
            <Link
              href={
                next.kind === "roadmap"
                  ? `${
                      nextRoadmapPath
                        ? prefixLocale(nextRoadmapPath, locale)
                        : savedItemHref(locale, "roadmap", next.slug)
                    }#roadmap-progress`
                  : sessionHref(locale, next.id)
              }
              className={pkButtonVariants()}
            >
              {next.kind === "roadmap"
                ? t("continueRoadmapAction")
                : next.status === "active"
                  ? t("continueResume")
                  : t("continueReview")}
            </Link>
          </div>
        ) : (
          <EmptyState
            compact
            headingLevel={3}
            icon="chat"
            title={t("continueEmptyTitle")}
            description={t("continueEmpty")}
            action={
              <Link href={practiceHref} className={memberLinkClass}>
                {t("interviewsStart")}
              </Link>
            }
          />
        )}
      </section>
      <section
        aria-labelledby="pk-dash-saved"
        className="flex flex-col gap-3 rounded-pk-lg border border-pk-line bg-pk-surface p-5 shadow-pk-sm"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2
            id="pk-dash-saved"
            className="text-base font-semibold text-pk-ink"
          >
            {t("savedHeading")}
          </h2>
          <span className="text-sm text-pk-ink-muted">
            {t("savedCount", { count: savedTotal })}
          </span>
        </div>
        {overview.saved.length === 0 ? (
          <EmptyState
            compact
            headingLevel={3}
            icon="bookmark"
            title={t("savedEmpty")}
            description={t("savedEmptyBody")}
            action={
              <Link href={searchHref} className={memberLinkClass}>
                {t("searchTitle")}
              </Link>
            }
          />
        ) : (
          <>
            <ul className="flex flex-col divide-y divide-pk-line">
              {overview.saved.map((item) => (
                <li
                  key={`${item.targetType}:${item.targetId}`}
                  className="flex flex-col gap-0.5 py-2"
                >
                  {item.available && item.slug ? (
                    <Link
                      href={savedItemHref(
                        locale,
                        item.targetType,
                        item.slug,
                        companyPages,
                      )}
                      className="min-h-11 content-center font-medium text-pk-ink hover:underline"
                      lang="en"
                      dir="auto"
                    >
                      {item.title}
                    </Link>
                  ) : (
                    <span className="min-h-11 content-center text-pk-ink-muted">
                      {t("savedUnavailable")}
                    </span>
                  )}
                  <span className="text-xs text-pk-ink-muted">
                    {tk(itemKindLabelKey(item.targetType))}
                  </span>
                </li>
              ))}
            </ul>
            <Link
              href={prefixLocale(`${PREPKIT_PATHS.member}/saved`, locale)}
              className={memberLinkClass}
            >
              {t("savedViewAll")}
            </Link>
          </>
        )}
      </section>

      <section
        aria-labelledby="pk-dash-progress"
        className="flex flex-col gap-3 rounded-pk-lg border border-pk-line bg-pk-surface p-5 shadow-pk-sm"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2
            id="pk-dash-progress"
            className="text-base font-semibold text-pk-ink"
          >
            {t("progressHeading")}
          </h2>
        </div>
        {overview.progress.length === 0 ? (
          <EmptyState
            compact
            headingLevel={3}
            icon="roadmap"
            title={t("progressEmptyTitle")}
            description={t("progressEmpty")}
            action={
              <Link
                href={prefixLocale(PREPKIT_PATHS.roadmaps, locale)}
                className={memberLinkClass}
              >
                {t("browseRoadmaps")}
              </Link>
            }
          />
        ) : (
          <>
            <ul className="flex flex-col gap-3">
              {overview.progress.slice(0, 5).map((row) => (
                <li key={row.roadmapId} className="flex flex-col gap-1.5">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    {row.available && row.slug ? (
                      <Link
                        href={savedItemHref(locale, "roadmap", row.slug)}
                        className="min-h-11 content-center font-medium text-pk-ink hover:underline"
                        lang="en"
                        dir="auto"
                      >
                        {row.title}
                      </Link>
                    ) : (
                      <span className="min-h-11 content-center text-pk-ink-muted">
                        {t("savedUnavailable")}
                      </span>
                    )}
                    <span className="text-sm text-pk-ink-muted">
                      {t("progressSteps", {
                        completed: row.completed,
                        total: row.total,
                      })}
                    </span>
                  </div>
                  <ProgressBar value={row.completed} max={row.total} />
                </li>
              ))}
            </ul>
            <Link
              href={prefixLocale(`${PREPKIT_PATHS.member}/progress`, locale)}
              className={memberLinkClass}
            >
              {t("progressViewAll")}
            </Link>
          </>
        )}
      </section>

      <section
        aria-labelledby="pk-dash-practice"
        className="flex flex-col gap-3 rounded-pk-lg border border-pk-line bg-pk-surface p-5 shadow-pk-sm lg:col-span-2"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2
            id="pk-dash-practice"
            className="text-base font-semibold text-pk-ink"
          >
            {t("interviewsHeading")}
          </h2>
          <Link href={practiceHref} className={memberLinkClass}>
            {t("interviewsStart")}
          </Link>
        </div>
        {overview.interviews.length === 0 ? (
          <EmptyState
            compact
            headingLevel={3}
            icon="chat"
            title={t("interviewsEmpty")}
            description={t("interviewsEmptyBody")}
          />
        ) : (
          <>
            <ul className="flex flex-col divide-y divide-pk-line">
              {overview.interviews.map((session) => (
                <HistorySessionItem
                  key={session.id}
                  locale={locale}
                  session={session}
                />
              ))}
            </ul>
            <Link
              href={prefixLocale(
                `${PREPKIT_PATHS.member}/interviews/history`,
                locale,
              )}
              className={memberLinkClass}
            >
              {t("interviewsViewAll")}
            </Link>
            <p className="text-xs text-pk-ink-muted">
              {ti("feedbackDisclosure")}
            </p>
          </>
        )}
      </section>
    </div>
  );
}
