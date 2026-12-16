import { getTranslations } from "next-intl/server";
import Link from "next/link";

import { type Locale, prefixLocale } from "@/lib/i18n/config";
import { PREPKIT_PATHS } from "@/lib/prepkit/navigation";
import {
  type DimensionProfile,
  type SkillProfile,
  suggestWeeklyMock,
} from "@/lib/prepkit/skill-profile";

import { MemberMessages } from "./member-messages";
import { formatMemberDate } from "./shared";

const linkClass =
  "inline-flex min-h-11 items-center font-medium text-pk-accent-text underline underline-offset-4";

/**
 * The skill profile (prompt 67 W.1, W.8, W.10): per-dimension scores from
 * rubric history as evidence ("Trade-off reasoning: 2, 2, 3, 3 over 4
 * weeks"), the member's own quotes behind the lowest scores, and the weakest
 * dimension once there is enough data. No streaks and no loss framing.
 */
export async function SkillProfileView({
  locale,
  profile,
  drills,
}: {
  locale: Locale;
  profile: SkillProfile;
  /** Real counts from the drill queue, or null when they could not load. */
  drills: { open: number; due: number } | null;
}) {
  const t = await getTranslations({
    locale,
    namespace: "prepkit.member.profile",
  });
  const rubric = await getTranslations({
    locale,
    namespace: "prepkit.interview.rubric",
  });
  const topicName = await getTranslations({
    locale,
    namespace: "prepkit.registries.topics",
  });
  const label = (key: string) =>
    rubric.has(key as never) ? rubric(key as never) : key;
  const number = new Intl.NumberFormat(locale);
  const list = new Intl.ListFormat(locale, { style: "short", type: "unit" });
  const member = (path: string) =>
    prefixLocale(`${PREPKIT_PATHS.member}${path}`, locale);
  const empty = profile.core.length === 0 && profile.round.length === 0;
  const trend = (item: DimensionProfile) => {
    const scores = item.points
      .flatMap((point) => (point.score === null ? [] : [point.score]))
      .map((score) => number.format(score));
    const dimension = label(item.dimension);
    if (scores.length === 1)
      return t("trendSingle", { dimension, scores: scores[0] ?? "" });
    const joined = list.format(scores);
    return item.spanDays >= 14
      ? t("trendWeeks", {
          dimension,
          scores: joined,
          weeks: Math.round(item.spanDays / 7),
        })
      : t("trendDays", { dimension, scores: joined, days: item.spanDays });
  };
  const group = (title: string, items: DimensionProfile[], note?: string) =>
    items.length ? (
      <article
        aria-label={title}
        className="space-y-3 rounded-pk-lg border border-pk-line bg-pk-surface p-5 shadow-pk-sm"
      >
        <h3 className="text-base font-semibold">{title}</h3>
        {note ? <p className="text-sm text-pk-ink-muted">{note}</p> : null}
        <ul className="flex flex-col divide-y divide-pk-line">
          {items.map((item) => (
            <li
              key={item.dimension}
              className="space-y-1 py-3"
              data-profile-dimension={item.dimension}
            >
              <p className="flex flex-wrap items-baseline justify-between gap-x-3">
                <span className="font-medium">{label(item.dimension)}</span>
                <span className="text-sm text-pk-ink-muted">
                  {item.state === "not_enough"
                    ? t("notEnough", { count: item.assessed })
                    : t(`state.${item.state}`)}
                </span>
              </p>
              {item.assessed > 0 ? (
                <p className="text-sm">{trend(item)}</p>
              ) : (
                <p className="text-sm text-pk-ink-muted">{t("noneAssessed")}</p>
              )}
              {item.lowest.length ? (
                <details>
                  <summary className="min-h-11 cursor-pointer content-center text-sm">
                    {t("lowest")}
                  </summary>
                  <ul className="space-y-2">
                    {item.lowest.map((quote) => (
                      <li key={`${quote.sessionId}-${quote.excerpt}`}>
                        <blockquote
                          dir="auto"
                          className="break-words border-s-2 border-pk-line ps-3 text-sm"
                        >
                          {quote.excerpt}
                        </blockquote>
                        <p className="ps-3 text-xs text-pk-ink-muted">
                          {t("lowestItem", {
                            score: quote.score,
                            date: formatMemberDate(locale, quote.date) ?? "",
                          })}
                        </p>
                      </li>
                    ))}
                  </ul>
                </details>
              ) : null}
            </li>
          ))}
        </ul>
      </article>
    ) : null;
  return (
    <MemberMessages locale={locale} sections={[]}>
      <section
        aria-labelledby="pk-skill-profile"
        className="space-y-4"
        data-skill-profile
      >
        <div className="space-y-1">
          <h2
            id="pk-skill-profile"
            className="text-lg font-semibold text-pk-ink"
          >
            {t("heading")}
          </h2>
          <p className="max-w-pk-prose text-sm text-pk-ink-muted">
            {t("intro")}
          </p>
        </div>
        {empty ? (
          <p className="text-sm text-pk-ink-muted">{t("empty")}</p>
        ) : (
          <>
            <p className="font-medium" data-profile-weakest>
              {profile.weakest
                ? t("weakest", { dimension: label(profile.weakest) })
                : t("noWeakest")}
            </p>
            {drills ? (
              <p className="text-sm">
                {t("drillsReady", { count: drills.open })}{" "}
                {drills.open > 0 ? (
                  <Link href={member("/drills")} className={linkClass}>
                    {t("drillsLink")}
                  </Link>
                ) : null}
              </p>
            ) : null}
            {suggestWeeklyMock(profile, new Date()) ? (
              <p className="text-sm">
                {t("weekly")}{" "}
                <Link href={member("/interviews")} className={linkClass}>
                  {t("weeklyAction")}
                </Link>
              </p>
            ) : null}
            {group(t("groups.core"), profile.core)}
            {group(t("groups.round"), profile.round, t("roundNote"))}
            {profile.topics.length ? (
              <article
                aria-label={t("topics")}
                className="space-y-3 rounded-pk-lg border border-pk-line bg-pk-surface p-5 shadow-pk-sm"
              >
                <h3 className="text-base font-semibold">{t("topics")}</h3>
                <ul className="space-y-2 text-sm">
                  {profile.topics.map((topic) => (
                    <li key={topic.topicId}>
                      <span className="font-medium">
                        {topicName.has(topic.topicId as never)
                          ? topicName(topic.topicId as never)
                          : topic.topicId}
                      </span>
                      {": "}
                      {list.format(
                        topic.dimensions.map((item) =>
                          t("topicScores", {
                            dimension: label(item.dimension),
                            scores: list.format(
                              item.scores.map((score) => number.format(score)),
                            ),
                          }),
                        ),
                      )}
                    </li>
                  ))}
                </ul>
              </article>
            ) : null}
          </>
        )}
      </section>
    </MemberMessages>
  );
}
