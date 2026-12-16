import { getTranslations } from "next-intl/server";

import { StatePanel } from "@/components/prepkit/state-panel";
import type { Locale } from "@/lib/i18n/config";
import { RUBRIC_CRITERIA } from "@/lib/prepkit/interview";
import {
  type TrendGroup,
  assessedAverage,
} from "@/lib/prepkit/interview-history";
import type { SkillProfile } from "@/lib/prepkit/skill-profile";

import { formatMemberDate } from "./shared";

export type TrendsRead = {
  groups: TrendGroup[];
  profile?: SkillProfile;
} | null;

const WIDTH = 120;
const HEIGHT = 32;

/**
 * A decorative line of 1-4 scores. A `null` (not assessed) breaks the line,
 * so a gap is never drawn as zero. The table below carries the same data.
 */
function Sparkline({ values }: { values: Array<number | null> }) {
  const step = values.length > 1 ? WIDTH / (values.length - 1) : 0;
  const x = (index: number) => (values.length > 1 ? index * step : WIDTH / 2);
  const y = (score: number) => 4 + ((4 - score) / 3) * (HEIGHT - 8);
  const segments: string[] = [];
  let current = "";
  values.forEach((value, index) => {
    if (value === null) {
      if (current) segments.push(current);
      current = "";
      return;
    }
    current += `${current ? " L" : "M"}${x(index).toFixed(1)} ${y(value).toFixed(1)}`;
  });
  if (current) segments.push(current);
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      viewBox={`-4 0 ${WIDTH + 8} ${HEIGHT}`}
      className="h-8 w-32 shrink-0 text-pk-accent-text"
      data-sparkline
    >
      {segments.map((segment) => (
        <path
          key={segment}
          d={segment}
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ))}
      {values.map((value, index) =>
        value === null ? null : (
          <circle
            // biome-ignore lint/suspicious/noArrayIndexKey: points are positional.
            key={index}
            cx={x(index)}
            cy={y(value)}
            r="2.5"
            fill="currentColor"
          />
        ),
      )}
    </svg>
  );
}

/**
 * Rubric trends from accepted reports (prompt 61 P2.11), one block per mode
 * and rubric version. Each criterion has a visible name, its average of
 * assessed scores, and a decorative line; the table is the full text
 * equivalent with `not assessed` written out.
 */
export async function HistoryTrends({
  locale,
  data,
}: {
  locale: Locale;
  data: TrendsRead;
}) {
  const t = await getTranslations({
    locale,
    namespace: "prepkit.member.history",
  });
  const ti = await getTranslations({ locale, namespace: "prepkit.interview" });
  const tp = await getTranslations({ locale, namespace: "prepkit.practice" });
  return (
    <section aria-labelledby="pk-history-trends" className="space-y-4">
      <div className="space-y-1">
        <h2
          id="pk-history-trends"
          className="text-lg font-semibold text-pk-ink"
        >
          {t("trends.heading")}
        </h2>
        <p className="max-w-pk-prose text-sm text-pk-ink-muted">
          {t("trends.intro")}
        </p>
      </div>
      {data === null ? (
        <StatePanel kind="error" headingLevel={3} title={t("trends.error")} />
      ) : data.groups.length === 0 ? (
        <StatePanel
          kind="empty"
          headingLevel={3}
          title={t("trends.emptyTitle")}
          body={t("trends.emptyBody")}
        />
      ) : (
        <>
          <p className="text-xs text-pk-ink-muted">{t("trends.gapNote")}</p>
          {data.groups.map((group) => {
            const mode = ti(`modes.${group.mode}`);
            const headingId = `pk-trend-${group.mode}-${group.rubricVersion}`;
            return (
              <article
                key={headingId}
                aria-labelledby={headingId}
                className="space-y-3 rounded-pk-lg border border-pk-line bg-pk-surface p-5 shadow-pk-sm"
              >
                <h3 id={headingId} className="text-base font-semibold">
                  {t("trends.groupHeading", {
                    mode,
                    version: group.rubricVersion,
                  })}
                </h3>
                {group.points.length === 1 ? (
                  <p className="text-sm text-pk-ink-muted">
                    {t("trends.single")}
                  </p>
                ) : null}
                <ul className="grid gap-2 sm:grid-cols-2">
                  {RUBRIC_CRITERIA.map((criterion) => {
                    const values = group.points.map(
                      (point) => point.scores[criterion],
                    );
                    const average = assessedAverage(values);
                    return (
                      <li
                        key={criterion}
                        className="flex min-w-0 items-center justify-between gap-3"
                      >
                        <span className="min-w-0 text-sm">
                          <span className="block font-medium text-pk-ink">
                            {ti(`rubric.${criterion}`)}
                          </span>
                          <span className="block text-pk-ink-muted">
                            {average === null
                              ? t("trends.averageNone")
                              : t("trends.average", {
                                  value: new Intl.NumberFormat(locale, {
                                    maximumFractionDigits: 1,
                                  }).format(average),
                                })}
                          </span>
                        </span>
                        <span dir="ltr" className="flex">
                          <Sparkline values={values} />
                        </span>
                      </li>
                    );
                  })}
                </ul>
                {/* Fixed layout reflows at phone width instead of scrolling
                    sideways; long criterion names wrap between words. */}
                <div>
                  <table className="w-full table-fixed text-start text-xs [overflow-wrap:break-word] sm:text-sm">
                    <caption className="pb-2 text-start text-xs text-pk-ink-muted">
                      {t("trends.caption", { mode })}
                    </caption>
                    <thead>
                      <tr className="border-b border-pk-line">
                        <th scope="col" className="py-1 pe-3 text-start">
                          {t("trends.date")}
                        </th>
                        {RUBRIC_CRITERIA.map((criterion) => (
                          <th
                            key={criterion}
                            scope="col"
                            className="py-1 pe-3 text-start"
                          >
                            {ti(`rubric.${criterion}`)}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {group.points.map((point) => (
                        <tr
                          key={point.sessionId}
                          className="border-b border-pk-line last:border-0"
                        >
                          <th
                            scope="row"
                            className="py-1 pe-3 text-start font-normal"
                          >
                            {formatMemberDate(locale, point.date)}
                          </th>
                          {RUBRIC_CRITERIA.map((criterion) => {
                            const score = point.scores[criterion];
                            return (
                              <td
                                key={criterion}
                                className={
                                  score === null
                                    ? "py-1 pe-3 italic text-pk-ink-muted"
                                    : "py-1 pe-3"
                                }
                              >
                                {score === null
                                  ? t("trends.gap")
                                  : tp("score", { score })}
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </article>
            );
          })}
        </>
      )}
    </section>
  );
}
