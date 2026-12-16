import { getTranslations } from "next-intl/server";
import Link from "next/link";

import { pkButtonVariants } from "@/components/prepkit/button";
import { EmptyState } from "@/components/prepkit/empty-state";
import { type Locale, prefixLocale } from "@/lib/i18n/config";
import { guideTarget } from "@/lib/prepkit/guide/entry";
import { PREPKIT_PATHS } from "@/lib/prepkit/shell";
import { createTRPCApi } from "@/lib/trpc/server-caller";

import { ProgressBar } from "./dashboard-view";
import {
  SectionError,
  attempt,
  formatMemberDate,
  savedItemHref,
} from "./shared";

/**
 * Roadmap progress summaries.
 */
export async function ProgressView({ locale }: { locale: Locale }) {
  const t = await getTranslations({
    locale,
    namespace: "prepkit.member.progress",
  });
  const rows = await attempt(async () =>
    (await createTRPCApi()).account.progress(),
  );
  if (!rows) {
    return (
      <SectionError
        headingLevel={2}
        title={t("errorTitle")}
        body={t("errorBody")}
        retryLabel={t("retry")}
        retryHref={prefixLocale(`${PREPKIT_PATHS.member}/progress`, locale)}
      />
    );
  }
  if (rows.length === 0) {
    return (
      <EmptyState
        icon="roadmap"
        title={t("emptyTitle")}
        description={t("emptyBody")}
        action={
          <Link
            href={prefixLocale(PREPKIT_PATHS.roadmaps, locale)}
            className={pkButtonVariants()}
          >
            {t("search")}
          </Link>
        }
      />
    );
  }
  const completed = rows.reduce((sum, row) => sum + row.completed, 0);

  return (
    <div className="flex flex-col gap-5" {...guideTarget("progress.summary")}>
      <p className="text-sm text-pk-ink-muted">
        {t("usage", { count: completed })}
      </p>
      <ul className="flex flex-col gap-3">
        {rows.map((row) => (
          <li
            key={row.roadmapId}
            className="flex flex-col gap-2 rounded-pk-lg border border-pk-line bg-pk-surface p-5 shadow-pk-sm"
          >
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
                  {t("unavailableItem")}
                </span>
              )}
              <span className="text-sm text-pk-ink">
                {t("steps", { completed: row.completed, total: row.total })}
              </span>
            </div>
            <ProgressBar value={row.completed} max={row.total} />
            <span className="text-xs text-pk-ink-muted">
              {t("updatedOn", {
                date: formatMemberDate(locale, row.updatedAt) ?? "",
              })}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
