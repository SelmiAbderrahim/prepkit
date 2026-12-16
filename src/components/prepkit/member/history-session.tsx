import { getTranslations } from "next-intl/server";
import Link from "next/link";

import { pkButtonVariants } from "@/components/prepkit/button";
import { type Locale, prefixLocale } from "@/lib/i18n/config";
import { PREPKIT_PATHS } from "@/lib/prepkit/navigation";

import { DeleteSessionButton } from "./list-actions";
import { formatMemberDate } from "./shared";

export type HistorySession = {
  id: string;
  mode: string;
  status: "active" | "completed" | "abandoned";
  startedAt: string;
  endedAt: string | null;
  question?: { slug: string; title: string } | null;
  report: {
    criteria: { key: string; assessed: boolean; score: number | null }[];
  } | null;
};

/** `/member/interviews?session=<id>`: practice reopens the owned session. */
export function sessionHref(locale: Locale, id: string): string {
  return prefixLocale(
    `${PREPKIT_PATHS.member}/interviews?session=${encodeURIComponent(id)}`,
    locale,
  );
}

/**
 * One owned practice session (prompt 61 P2.11), shared by Overview's Recent
 * practice and the history page: mode, status and date, the catalog
 * question if any, rubric scores with `not assessed` as text (never zero),
 * and resume/report/delete actions. The practice page re-reads the session
 * for the signed-in member, so a foreign id opens nothing.
 */
export async function HistorySessionItem({
  locale,
  session,
}: {
  locale: Locale;
  session: HistorySession;
}) {
  const t = await getTranslations({
    locale,
    namespace: "prepkit.member.dashboard",
  });
  const h = await getTranslations({
    locale,
    namespace: "prepkit.member.history",
  });
  const ti = await getTranslations({ locale, namespace: "prepkit.interview" });
  const tp = await getTranslations({ locale, namespace: "prepkit.practice" });
  const tv = await getTranslations({
    locale,
    namespace: "prepkit.member.privacy",
  });
  const statusId = `pk-session-${session.id}`;
  const action =
    session.status === "active"
      ? h("actions.resume")
      : session.report
        ? h("actions.report")
        : h("actions.open");
  return (
    <li className="flex flex-col gap-2 py-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="font-medium text-pk-ink">
          {ti(`modes.${session.mode}` as "modes.technical")}
        </span>
        <span id={statusId} className="text-sm text-pk-ink-muted">
          {t(`interviewStatus.${session.status}`, {
            date: formatMemberDate(locale, session.startedAt) ?? "",
          })}
        </span>
      </div>
      {session.question ? (
        <p className="text-sm text-pk-ink-muted">
          {h("question")}{" "}
          <Link
            prefetch={false}
            href={prefixLocale(
              `/questions/${encodeURIComponent(session.question.slug)}`,
              locale,
            )}
            className="font-medium text-pk-ink underline-offset-4 hover:underline"
            lang="en"
            dir="auto"
          >
            {session.question.title}
          </Link>
        </p>
      ) : null}
      {session.report ? (
        <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:grid-cols-4">
          {session.report.criteria.map((criterion) => (
            <div key={criterion.key} className="flex flex-col">
              <dt className="text-pk-ink-muted">
                {ti(`rubric.${criterion.key}` as "rubric.correctness")}
              </dt>
              <dd className="text-pk-ink">
                {criterion.assessed && criterion.score !== null
                  ? tp("score", { score: criterion.score })
                  : ti("notAssessed")}
              </dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="text-sm text-pk-ink-muted">{t("interviewNoReport")}</p>
      )}
      <div className="flex flex-wrap items-start gap-3">
        <Link
          prefetch={false}
          href={sessionHref(locale, session.id)}
          aria-describedby={statusId}
          className={pkButtonVariants({ variant: "secondary" })}
        >
          {action}
        </Link>
        <DeleteSessionButton
          sessionId={session.id}
          describedBy={statusId}
          labels={{
            action: t("interviewDelete"),
            confirm: t("interviewDeleteConfirm"),
            confirmAction: tv("deleteConfirm"),
            pending: tv("deletePending"),
            cancel: tv("cancel"),
            offline: tv("offline"),
            failed: tv("failed"),
          }}
        />
      </div>
    </li>
  );
}
