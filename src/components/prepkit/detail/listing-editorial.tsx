import { getTranslations } from "next-intl/server";

import type { Locale } from "@/lib/i18n/config";
import type { ListingEditorial } from "@/lib/prepkit/listing-editorial";
import { shownSummary } from "@/lib/prepkit/summary-boilerplate";

/**
 * Prompt 60: reviewed PrepKit overview for a listing. Server-rendered static
 * copy (no client bundle). The prose is PrepKit's own, translated into the
 * page locale, and is kept visibly separate from the licensed source text.
 * Practice advice is labelled as PrepKit's suggestion. Evidence paths and
 * headings are source-language identifiers and stay LTR English.
 */
export async function ListingEditorialSection({
  locale,
  editorial,
  sourceCommit,
  summaryShown = false,
}: {
  locale: Locale;
  editorial: ListingEditorial;
  sourceCommit: string | null;
  /** P1-28: the page already shows the summary as its direct answer. */
  summaryShown?: boolean;
}) {
  const t = await getTranslations({
    locale,
    namespace: "prepkit.detail.editorial",
  });
  const copy = editorial.locales[locale] ?? editorial.locales.en;
  const reviewed = new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    timeZone: "UTC",
  }).format(new Date(editorial.reviewedAt));
  const levels = editorial.levels.length
    ? editorial.levels.map((level) => t(`levels.${level}`)).join(", ")
    : t("levelsUnknown");
  const paths = [...new Set(editorial.evidence.map((item) => item.path))];
  return (
    <section
      aria-labelledby="prepkit-overview"
      className="max-w-pk-prose space-y-4"
      data-listing-editorial
    >
      <h2 id="prepkit-overview" className="text-lg font-semibold">
        {t("heading")}
      </h2>
      <p className="text-sm text-pk-ink-muted">{t("intro")}</p>
      {summaryShown || !shownSummary(copy.summary) ? null : (
        <p className="text-pk-ink">{copy.summary}</p>
      )}
      <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[max-content_1fr]">
        <div className="contents">
          <dt className="font-medium text-pk-ink">{t("levelsLabel")}</dt>
          <dd className="text-pk-ink-muted">{levels}</dd>
        </div>
        <div className="contents">
          <dt className="font-medium text-pk-ink">{t("formatLabel")}</dt>
          <dd className="text-pk-ink-muted">
            {t(`formats.${editorial.format}`)}
          </dd>
        </div>
      </dl>
      <div className="space-y-2">
        <h3 className="font-semibold">{t("coverageHeading")}</h3>
        <ul className="ms-5 list-disc space-y-1">
          {copy.coverage.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </div>
      <div className="space-y-2 rounded-pk-lg border border-pk-line bg-pk-surface p-5 shadow-pk-sm">
        <h3 className="font-semibold">{t("practiceHeading")}</h3>
        <p className="text-xs text-pk-ink-muted">{t("practiceNote")}</p>
        <p>{copy.practice}</p>
      </div>
      <div className="space-y-2">
        <h3 className="font-semibold">{t("limitationsHeading")}</h3>
        <p>{copy.limitations}</p>
      </div>
      <div className="space-y-2">
        <h3 className="font-semibold">{t("accessHeading")}</h3>
        <p>{copy.access}</p>
      </div>
      <p className="text-xs text-pk-ink-muted">
        {t("reviewed", { date: reviewed })}
        {sourceCommit ? (
          <>
            {" "}
            {t("sourceCommit")}{" "}
            <bdi dir="ltr" className="font-mono">
              {sourceCommit.slice(0, 12)}
            </bdi>
          </>
        ) : null}
      </p>
      <details className="text-xs text-pk-ink-muted">
        <summary className="inline-flex min-h-11 cursor-pointer items-center">
          {t("evidenceHeading", { count: paths.length })}
        </summary>
        <ul className="ms-5 list-disc space-y-1">
          {paths.map((path) => (
            <li key={path}>
              <bdi dir="ltr" lang="en" className="break-all font-mono">
                {path}
              </bdi>
            </li>
          ))}
        </ul>
      </details>
    </section>
  );
}
