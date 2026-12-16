import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import Link from "next/link";

import { pkButtonVariants } from "@/components/prepkit/button";
import { EmptyState } from "@/components/prepkit/empty-state";
import {
  type HistorySession,
  HistorySessionItem,
} from "@/components/prepkit/member/history-session";
import {
  HistoryTrends,
  type TrendsRead,
} from "@/components/prepkit/member/history-trends";
import { SectionError } from "@/components/prepkit/member/shared";
import { SkillProfileView } from "@/components/prepkit/member/skill-profile";
import { ShellPageHeader } from "@/components/prepkit/shell/page-header";
import { SectionBreadcrumb } from "@/components/prepkit/shell/section-breadcrumb";
import { type Locale, parseLocale, prefixLocale } from "@/lib/i18n/config";
import { prepkitMetadata } from "@/lib/prepkit/metadata";
import { PREPKIT_PATHS } from "@/lib/prepkit/navigation";
import { createTRPCApi } from "@/lib/trpc/server-caller";
import { getShellViewer } from "@/server/prepkit/shell-viewer";

/**
 * Practice history (prompt 61 P2.11). Protected by the member layout and
 * read again on the server for the session member: a keyset page of owned
 * sessions with resume, feedback and delete, plus rubric trends. Private metadata: `noindex, nofollow`.
 */
type Props = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

const PATH = `${PREPKIT_PATHS.member}/interviews/history`;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const locale = parseLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({
    locale,
    namespace: "prepkit.member.history",
  });
  return prepkitMetadata({
    locale,
    path: PATH,
    title: t("metaTitle"),
    description: t("metaDescription"),
    visibility: "private",
  });
}

type HistoryPage = { items: HistorySession[]; nextCursor: string | null };

export default async function PracticeHistoryPage({
  params,
  searchParams,
}: Props) {
  const locale: Locale = parseLocale((await params).locale);
  setRequestLocale(locale);
  const viewer = await getShellViewer();
  if (viewer.status !== "member") return null;
  const t = await getTranslations({
    locale,
    namespace: "prepkit.member.history",
  });
  const query = await searchParams;
  const requested =
    typeof query.cursor === "string" && query.cursor.length <= 200
      ? query.cursor
      : undefined;
  const api = await createTRPCApi();
  let cursorInvalid = query.cursor !== undefined && !requested;
  let page: HistoryPage | null = null;
  try {
    page = await api.account.interviewHistory(
      requested ? { cursor: requested } : {},
    );
  } catch {
    // A stale or forged cursor falls back to the newest page and says so;
    // anything else is a load error.
    if (requested) {
      cursorInvalid = true;
      page = await api.account.interviewHistory({}).catch(() => null);
    }
  }
  const trends: TrendsRead = await api.account
    .interviewTrends()
    .catch(() => null);
  // Prompt 67 W.1: real drill counts beside the skill profile.
  const drills = trends?.profile
    ? await api.drills.overview().catch(() => null)
    : null;
  const historyHref = prefixLocale(PATH, locale);
  const practiceHref = prefixLocale(
    `${PREPKIT_PATHS.member}/interviews`,
    locale,
  );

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
      <div className="space-y-8">
        {cursorInvalid ? (
          <p
            role="status"
            className="rounded-pk-lg border border-pk-line bg-pk-sunken p-4 text-sm text-pk-ink"
          >
            {t("cursorInvalid")}
          </p>
        ) : null}
        <section aria-labelledby="pk-history-list" className="space-y-3">
          <h2
            id="pk-history-list"
            className="text-lg font-semibold text-pk-ink"
          >
            {t("listHeading")}
          </h2>
          {page === null ? (
            <SectionError
              title={t("loadErrorTitle")}
              body={t("loadErrorBody")}
              retryLabel={t("retry")}
              retryHref={historyHref}
            />
          ) : page.items.length === 0 ? (
            <EmptyState
              icon="chat"
              headingLevel={3}
              title={t("emptyTitle")}
              description={t("emptyBody")}
              action={
                <Link href={practiceHref} className={pkButtonVariants()}>
                  {t("emptyAction")}
                </Link>
              }
            />
          ) : (
            <>
              <ul className="flex flex-col divide-y divide-pk-line rounded-pk-lg border border-pk-line bg-pk-surface px-4">
                {page.items.map((session) => (
                  <HistorySessionItem
                    key={session.id}
                    locale={locale}
                    session={session}
                  />
                ))}
              </ul>
              {requested || page.nextCursor ? (
                <nav
                  aria-label={t("listHeading")}
                  className="flex flex-wrap items-center gap-3"
                >
                  {/* Plain anchors: Next 15.5's client navigation between
                      search params of the same route can stall without
                      committing (prompt 61 Phase 2, D1). */}
                  {requested && !cursorInvalid ? (
                    <a
                      href={historyHref}
                      className={pkButtonVariants({ variant: "secondary" })}
                    >
                      {t("newest")}
                    </a>
                  ) : null}
                  {page.nextCursor ? (
                    <a
                      href={`${historyHref}?cursor=${encodeURIComponent(page.nextCursor)}`}
                      className={pkButtonVariants({ variant: "secondary" })}
                    >
                      {t("older")}
                    </a>
                  ) : null}
                </nav>
              ) : null}
            </>
          )}
        </section>
        {trends?.profile ? (
          <SkillProfileView
            locale={locale}
            profile={trends.profile}
            drills={
              drills ? { open: drills.openCount, due: drills.dueCount } : null
            }
          />
        ) : null}
        <HistoryTrends locale={locale} data={trends} />
      </div>
    </>
  );
}
