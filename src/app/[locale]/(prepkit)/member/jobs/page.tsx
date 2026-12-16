import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import Link from "next/link";
import { notFound } from "next/navigation";

import { pkButtonVariants } from "@/components/prepkit/button";
import { EmptyState } from "@/components/prepkit/empty-state";
import {
  SectionError,
  formatMemberDate,
} from "@/components/prepkit/member/shared";
import { ShellPageHeader } from "@/components/prepkit/shell/page-header";
import { SectionBreadcrumb } from "@/components/prepkit/shell/section-breadcrumb";
import { parseLocale, prefixLocale } from "@/lib/i18n/config";
import { isFeatureOn } from "@/lib/prepkit/features";
import { prepkitMetadata } from "@/lib/prepkit/metadata";
import { createTRPCApi } from "@/lib/trpc/server-caller";
import { getShellViewer } from "@/server/prepkit/shell-viewer";

type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const locale = parseLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "prepkit.jobs.list" });
  return prepkitMetadata({
    locale,
    path: "/member/jobs",
    title: t("title"),
    description: t("description"),
    visibility: "private",
  });
}

/** The member's saved jobs (prompt 67, J.14). */
export default async function JobsPage({ params }: Props) {
  const locale = parseLocale((await params).locale);
  setRequestLocale(locale);
  if (!isFeatureOn("targetedPrep")) notFound();
  const viewer = await getShellViewer();
  if (viewer.status !== "member") return null;
  const t = await getTranslations({ locale, namespace: "prepkit.jobs.list" });
  const api = await createTRPCApi();
  const list = await api.jobs.list().catch(() => null);
  const newHref = prefixLocale("/member/jobs/new", locale);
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
        actions={
          <Link href={newHref} className={pkButtonVariants()}>
            {t("new")}
          </Link>
        }
      />
      {list === null ? (
        <SectionError
          title={t("errorTitle")}
          retryLabel={t("retry")}
          retryHref={prefixLocale("/member/jobs", locale)}
        />
      ) : list.length === 0 ? (
        <EmptyState
          icon="chat"
          title={t("emptyTitle")}
          description={t("emptyBody")}
          action={
            <Link href={newHref} className={pkButtonVariants()}>
              {t("new")}
            </Link>
          }
        />
      ) : (
        <ul className="flex flex-col divide-y divide-pk-line rounded-pk-lg border border-pk-line bg-pk-surface px-4">
          {list.map((job) => (
            <li
              key={job.id}
              className="flex flex-wrap items-center justify-between gap-3 py-3"
            >
              <div className="min-w-0">
                <Link
                  href={prefixLocale(`/member/jobs/${job.id}`, locale)}
                  className="min-h-11 content-center break-words font-medium hover:underline"
                  dir="auto"
                >
                  {job.title}
                </Link>
                <p className="text-sm text-pk-ink-muted">
                  {job.companyName ? <bdi>{job.companyName}</bdi> : null}
                  {job.companyName ? " · " : null}
                  {job.interviewDate
                    ? t("date", {
                        date:
                          formatMemberDate(
                            locale,
                            `${job.interviewDate}T00:00:00Z`,
                          ) ?? "",
                      })
                    : t("noDate")}
                </p>
              </div>
              <span className="text-sm text-pk-ink-muted">
                {job.hasGapPlan
                  ? t("stateGaps")
                  : job.hasQuestions
                    ? t("stateQuestions")
                    : t("stateBrief")}
              </span>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
