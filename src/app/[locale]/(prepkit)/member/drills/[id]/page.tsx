import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import { DeleteDrill } from "@/components/prepkit/drills/drill-actions";
import { DrillScreen } from "@/components/prepkit/drills/drill-screen";
import { MemberMessages } from "@/components/prepkit/member/member-messages";
import { formatMemberDate } from "@/components/prepkit/member/shared";
import { ShellPageHeader } from "@/components/prepkit/shell/page-header";
import {
  SectionBreadcrumb,
  drillsTitle,
} from "@/components/prepkit/shell/section-breadcrumb";
import { parseLocale, prefixLocale } from "@/lib/i18n/config";
import { drillIntro } from "@/lib/prepkit/drills";
import { isFeatureOn } from "@/lib/prepkit/features";
import { prepkitMetadata } from "@/lib/prepkit/metadata";
import { createTRPCApi } from "@/lib/trpc/server-caller";
import { getShellViewer } from "@/server/prepkit/shell-viewer";

type Props = { params: Promise<{ locale: string; id: string }> };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale: raw, id } = await params;
  const locale = parseLocale(raw);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "prepkit.drills.page" });
  return prepkitMetadata({
    locale,
    path: `/member/drills/${UUID.test(id) ? id : ""}`,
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
    <section aria-labelledby={id} className="space-y-2">
      <h2 id={id} className="text-base font-semibold">
        {title}
      </h2>
      {children}
    </section>
  );
}

/**
 * One drill (prompt 67 W.3, W.5). The text is a localized template filled
 * with stored parts: the question, the member's own low-scored answer and
 * the report's tips. A model only grades the new answer.
 */
export default async function DrillPage({ params }: Props) {
  const { locale: raw, id } = await params;
  const locale = parseLocale(raw);
  setRequestLocale(locale);
  if (!isFeatureOn("weaknessLoop") || !UUID.test(id)) notFound();
  const viewer = await getShellViewer();
  if (viewer.status !== "member") return null;
  const data = await (await createTRPCApi()).drills
    .read({ drillId: id })
    .catch(() => null);
  if (!data) notFound();
  const t = await getTranslations({ locale, namespace: "prepkit.drills.page" });
  const rubric = await getTranslations({
    locale,
    namespace: "prepkit.interview.rubric",
  });
  const topicName = await getTranslations({
    locale,
    namespace: "prepkit.registries.topics",
  });
  const { drill, attempts, pending } = data;
  const dimension = rubric.has(drill.dimension as never)
    ? rubric(drill.dimension as never)
    : drill.dimension;
  const intro = drillIntro(drill);
  const topic =
    drill.topicId && topicName.has(drill.topicId as never)
      ? topicName(drill.topicId as never)
      : (drill.topicId ?? "");
  return (
    <MemberMessages locale={locale} sections={["drills", "jobs"]}>
      <ShellPageHeader
        eyebrow={
          await SectionBreadcrumb({
            locale,
            parent: { area: "member", id: "interviews" },
            via: [
              {
                name: await drillsTitle(locale),
                url: prefixLocale("/member/drills", locale),
              },
            ],
            current: dimension,
          })
        }
        title={dimension}
        description={
          intro.key === "fromReport"
            ? t("fromReport", {
                date: formatMemberDate(locale, intro.values.date) ?? "",
                score: intro.values.score,
                dimension,
              })
            : t("fromTopic", { topic, dimension })
        }
        actions={
          <Link
            href={prefixLocale("/member/drills", locale)}
            className="inline-flex min-h-11 items-center font-medium text-pk-accent-text underline underline-offset-4"
          >
            {t("back")}
          </Link>
        }
      />
      <div className="space-y-6" data-drill-page>
        <Section id="pk-drill-question" title={t("question")}>
          <p className="whitespace-pre-wrap break-words" dir="auto">
            {drill.questionText}
          </p>
        </Section>
        {drill.weakExcerpt ? (
          <Section id="pk-drill-said" title={t("said")}>
            <blockquote
              dir="auto"
              className="whitespace-pre-wrap break-words border-s-2 border-pk-line ps-3"
            >
              {drill.weakExcerpt}
            </blockquote>
          </Section>
        ) : null}
        <Section id="pk-drill-tips" title={t("tips")}>
          {drill.tips.length ? (
            <ul className="list-disc space-y-1 ps-5">
              {drill.tips.map((tip) => (
                <li key={tip}>
                  <span dir="auto">{tip}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p>{t("noTips")}</p>
          )}
        </Section>
        {drill.state === "retired" ? (
          <p role="status" className="rounded-pk-lg bg-pk-sunken p-4">
            {t("retired")}
          </p>
        ) : (
          <section
            aria-labelledby="pk-drill-answer"
            className="space-y-4 rounded-pk-lg border border-pk-line bg-pk-surface p-5 shadow-pk-sm"
          >
            <h2 id="pk-drill-answer" className="text-base font-semibold">
              {t("answerHeading")}
            </h2>
            <p className="text-sm text-pk-ink-muted">{t("timeNote")}</p>
            <p className="text-sm text-pk-ink-muted">{t("providerNotice")}</p>
            <DrillScreen
              locale={locale}
              owner={viewer.userId}
              drill={{
                id: drill.id,
                dimension: drill.dimension,
                questionText: drill.questionText,
                tips: drill.tips,
                language: drill.language,
                previousScore: drill.lastScore ?? drill.sourceScore,
              }}
              pending={
                pending?.sessionActive
                  ? { sessionId: pending.sessionId, answer: pending.answer }
                  : null
              }
              canStart={data.canStart}
            />
          </section>
        )}
        <Section id="pk-drill-history" title={t("history")}>
          {attempts.length ? (
            <ol className="flex flex-col divide-y divide-pk-line">
              {attempts.map((attempt) => (
                <li key={attempt.id} className="space-y-1 py-3">
                  <p className="font-medium">
                    {attempt.gradedAt
                      ? formatMemberDate(locale, attempt.gradedAt)
                      : null}
                    {" · "}
                    {attempt.status === "assessed" && attempt.score !== null
                      ? t("attemptScore", { score: attempt.score })
                      : t("attemptNotAssessed")}
                  </p>
                  {attempt.answer ? (
                    <details>
                      <summary className="min-h-11 cursor-pointer content-center text-sm">
                        {t("attemptAnswer")}
                      </summary>
                      <p
                        className="whitespace-pre-wrap break-words text-sm"
                        dir="auto"
                      >
                        {attempt.answer}
                      </p>
                    </details>
                  ) : null}
                  {attempt.feedback ? (
                    <p className="text-sm text-pk-ink-muted" dir="auto">
                      {attempt.feedback}
                    </p>
                  ) : null}
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-sm text-pk-ink-muted">{t("historyEmpty")}</p>
          )}
        </Section>
        <DeleteDrill drillId={drill.id} locale={locale} />
      </div>
    </MemberMessages>
  );
}
