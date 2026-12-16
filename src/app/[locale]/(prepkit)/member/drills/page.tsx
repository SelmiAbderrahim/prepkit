import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import { pkButtonVariants } from "@/components/prepkit/button";
import {
  DeleteDrill,
  TopicDrillAdder,
} from "@/components/prepkit/drills/drill-actions";
import { EmptyState } from "@/components/prepkit/empty-state";
import { MemberMessages } from "@/components/prepkit/member/member-messages";
import {
  SectionError,
  formatMemberDate,
} from "@/components/prepkit/member/shared";
import { ShellPageHeader } from "@/components/prepkit/shell/page-header";
import { SectionBreadcrumb } from "@/components/prepkit/shell/section-breadcrumb";
import { parseLocale, prefixLocale } from "@/lib/i18n/config";
import { DRILL_MINUTES } from "@/lib/prepkit/drills";
import { isFeatureOn } from "@/lib/prepkit/features";
import { prepkitMetadata } from "@/lib/prepkit/metadata";
import { suggestWeeklyMock } from "@/lib/prepkit/skill-profile";
import { createTRPCApi } from "@/lib/trpc/server-caller";
import { getShellViewer } from "@/server/prepkit/shell-viewer";

type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const locale = parseLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "prepkit.drills" });
  return prepkitMetadata({
    locale,
    path: "/member/drills",
    title: t("metaTitle"),
    description: t("metaDescription"),
    visibility: "private",
  });
}

function Section({
  id,
  title,
  children,
}: {
  id: string;
  title: string;
  children: ReactNode;
}) {
  return (
    <section
      aria-labelledby={id}
      className="space-y-4 rounded-pk-lg border border-pk-line bg-pk-surface p-5 shadow-pk-sm"
    >
      <h2 id={id} className="text-base font-semibold">
        {title}
      </h2>
      {children}
    </section>
  );
}

type Item = {
  id: string;
  origin: "report" | "topic";
  dimension: string;
  questionText: string;
  topicId: string | null;
  state: "open" | "retired";
  dueDay: string | null;
  lastScore: number | null;
  sourceScore: number | null;
  attempts: number;
};

/** The weakness loop (prompt 67, Phase 2): due drills, schedule, all drills. */
export default async function DrillsPage({ params }: Props) {
  const locale = parseLocale((await params).locale);
  setRequestLocale(locale);
  if (!isFeatureOn("weaknessLoop")) notFound();
  const viewer = await getShellViewer();
  if (viewer.status !== "member") return null;
  const t = await getTranslations({ locale, namespace: "prepkit.drills" });
  const rubric = await getTranslations({
    locale,
    namespace: "prepkit.interview.rubric",
  });
  const topicName = await getTranslations({
    locale,
    namespace: "prepkit.registries.topics",
  });
  const api = await createTRPCApi();
  const overview = await api.drills.overview().catch(() => null);
  const href = (path: string) => prefixLocale(`/member${path}`, locale);
  if (!overview)
    return (
      <>
        <ShellPageHeader
          eyebrow={
            await SectionBreadcrumb({
              locale,
              parent: { area: "member", id: "interviews" },
              current: t("title"),
            })
          }
          title={t("title")}
          description={t("description")}
        />
        <SectionError
          title={t("errorTitle")}
          retryLabel={t("retry")}
          retryHref={href("/drills")}
        />
      </>
    );
  const topics = await api.drills.topics().catch(() => []);
  const day = (value: string) =>
    formatMemberDate(locale, `${value}T00:00:00Z`) ?? value;
  const label = (key: string) =>
    rubric.has(key as never) ? rubric(key as never) : key;
  const topic = (id: string) =>
    topicName.has(id as never) ? topicName(id as never) : id;
  const card = (item: Item, action: ReactNode) => (
    <li
      key={item.id}
      className="flex flex-wrap items-start justify-between gap-3 py-3"
      data-drill-item
    >
      <div className="min-w-0 flex-1 space-y-1">
        <p className="font-medium">
          {label(item.dimension)}
          {item.origin === "topic" && item.topicId ? (
            <span className="ms-2 text-sm font-normal text-pk-ink-muted">
              {t("card.topic", { topic: topic(item.topicId) })}
            </span>
          ) : null}
        </p>
        <p className="line-clamp-2 break-words text-sm" dir="auto">
          {item.questionText}
        </p>
        <p className="text-sm text-pk-ink-muted">
          {item.state === "retired"
            ? t("card.done")
            : item.dueDay && item.dueDay <= overview.today
              ? t("card.dueToday")
              : item.dueDay
                ? t("card.dueOn", { date: day(item.dueDay) })
                : t("card.open")}
          {" · "}
          {item.lastScore !== null
            ? t("card.lastScore", { score: item.lastScore })
            : item.sourceScore !== null
              ? t("card.reportScore", { score: item.sourceScore })
              : t("card.noScore")}
          {" · "}
          {t("card.attempts", { count: item.attempts })}
        </p>
      </div>
      {action}
    </li>
  );
  const open = (item: Item) => (
    <Link
      href={href(`/drills/${item.id}`)}
      className={pkButtonVariants({ variant: "secondary" })}
    >
      {item.state === "open" ? t("card.start") : t("card.open")}
    </Link>
  );
  return (
    <MemberMessages locale={locale} sections={["drills"]}>
      <ShellPageHeader
        eyebrow={
          await SectionBreadcrumb({
            locale,
            parent: { area: "member", id: "interviews" },
            current: t("title"),
          })
        }
        title={t("title")}
        description={t("description")}
      />
      <div className="space-y-6">
        <p className="text-sm text-pk-ink-muted">
          {t.rich("settingsNote", {
            link: (chunks) => (
              <Link
                href={href("/settings")}
                className="text-pk-accent-text underline underline-offset-4"
              >
                {chunks}
              </Link>
            ),
          })}
        </p>
        {suggestWeeklyMock(
          { lastFullInterview: overview.lastFullInterview },
          new Date(),
        ) && overview.all.length > 0 ? (
          <aside
            aria-labelledby="pk-drills-weekly"
            className="rounded-pk-lg border border-pk-line bg-pk-sunken p-4"
            data-drills-weekly
          >
            <h2 id="pk-drills-weekly" className="font-semibold">
              {t("weekly.title")}
            </h2>
            <p className="text-sm">{t("weekly.body")}</p>
            <Link
              href={href("/interviews")}
              className="inline-flex min-h-11 items-center text-sm font-medium text-pk-accent-text underline underline-offset-4"
            >
              {t("weekly.action")}
            </Link>
          </aside>
        ) : null}
        {overview.all.length === 0 ? (
          <EmptyState
            icon="progress"
            title={t("empty.title")}
            description={t("empty.body")}
            action={
              <Link href={href("/interviews")} className={pkButtonVariants()}>
                {t("empty.action")}
              </Link>
            }
          />
        ) : (
          <>
            <Section id="pk-drills-due" title={t("due.heading")}>
              <p data-drills-due-count>
                {t("due.count", { count: overview.dueCount })}
                {overview.dueCount > 0 ? (
                  <>
                    {" "}
                    {t("due.minutes", {
                      minutes: overview.dueCount * DRILL_MINUTES,
                    })}
                  </>
                ) : null}
              </p>
              {overview.overCap > 0 ? (
                <p className="text-sm text-pk-ink-muted">
                  {t("due.overCap", {
                    count: overview.overCap,
                    cap: overview.cap,
                  })}
                </p>
              ) : null}
              {overview.queue.length ? (
                <ul className="flex flex-col divide-y divide-pk-line">
                  {overview.queue.map((item) => card(item, open(item)))}
                </ul>
              ) : null}
            </Section>
            <Section id="pk-drills-upcoming" title={t("upcoming.heading")}>
              {overview.upcoming.length ? (
                <ul className="flex flex-col divide-y divide-pk-line">
                  {overview.upcoming.map((item) => card(item, open(item)))}
                </ul>
              ) : (
                <p className="text-sm text-pk-ink-muted">
                  {t("upcoming.empty")}
                </p>
              )}
            </Section>
            <Section id="pk-drills-all" title={t("all.heading")}>
              <p className="text-sm text-pk-ink-muted">{t("all.body")}</p>
              <ul className="flex flex-col divide-y divide-pk-line">
                {overview.all.map((item) =>
                  card(
                    item,
                    <div className="flex flex-wrap gap-2">
                      {open(item)}
                      <DeleteDrill
                        drillId={item.id}
                        locale={locale}
                        after="reload"
                      />
                    </div>,
                  ),
                )}
              </ul>
            </Section>
          </>
        )}
        <Section id="pk-drills-topics" title={t("topics.heading")}>
          <p className="text-sm text-pk-ink-muted">{t("topics.body")}</p>
          {topics.length ? (
            <TopicDrillAdder
              language={locale}
              topics={topics.map((item) => ({
                ...item,
                label: topic(item.topicId),
              }))}
            />
          ) : (
            <p className="text-sm">{t("topics.none")}</p>
          )}
        </Section>
      </div>
    </MemberMessages>
  );
}
