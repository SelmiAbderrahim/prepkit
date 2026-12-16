import { getTranslations } from "next-intl/server";
import Link from "next/link";
import type { ReactNode } from "react";

import { pkButtonVariants } from "@/components/prepkit/button";
import { EmptyState } from "@/components/prepkit/empty-state";
import { type Locale, prefixLocale } from "@/lib/i18n/config";
import { PREPKIT_PATHS } from "@/lib/prepkit/navigation";
import type { ValueBlocks as Blocks } from "@/server/prepkit/dashboard-blocks";

import { companyAnchor, formatMemberDate, memberLinkClass } from "./shared";

function Block({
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
      data-value-block={id}
      className="flex min-w-0 flex-col gap-3 rounded-pk-lg border border-pk-line bg-pk-surface p-5 shadow-pk-sm"
    >
      <h2 id={id} className="text-base font-semibold text-pk-ink">
        {title}
      </h2>
      {children}
    </section>
  );
}

/**
 * Next interview, Due today and Saved companies (prompt 67, F0.12). A block
 * whose feature is switched off is absent from `data` and renders nothing.
 * Each empty state starts the flow that fills the block.
 */
export async function ValueBlocks({
  locale,
  data,
}: {
  locale: Locale;
  data: Blocks;
}) {
  const t = await getTranslations({
    locale,
    namespace: "prepkit.member.valueBlocks",
  });
  const tp = await getTranslations({
    locale,
    namespace: "prepkit.companies",
  });
  if (
    data.nextInterview === undefined &&
    data.dueToday === undefined &&
    data.savedCompanies === undefined
  )
    return null;
  const member = (path: string) =>
    prefixLocale(`${PREPKIT_PATHS.member}${path}`, locale);
  const { nextInterview: next, dueToday: due, savedCompanies: saved } = data;
  return (
    <div className="mb-6 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
      {next !== undefined ? (
        <Block id="pk-value-interview" title={t("interview.title")}>
          {next ? (
            <>
              <p className="min-w-0 break-words font-medium" dir="auto">
                {next.title}
              </p>
              <p className="text-sm text-pk-ink-muted">
                {next.company ? (
                  <>
                    <bdi>{next.company}</bdi>
                    {" · "}
                  </>
                ) : null}
                {next.date
                  ? formatMemberDate(locale, `${next.date}T00:00:00Z`)
                  : t("interview.noDate")}
              </p>
              <Link
                href={member(`/jobs/${next.jobId}`)}
                className={memberLinkClass}
              >
                {t("interview.open")}
              </Link>
            </>
          ) : (
            <EmptyState
              compact
              headingLevel={3}
              icon="chat"
              title={t("interview.emptyTitle")}
              description={t("interview.emptyBody")}
              action={
                <Link href={member("/jobs/new")} className={pkButtonVariants()}>
                  {t("interview.start")}
                </Link>
              }
            />
          )}
        </Block>
      ) : null}
      {due !== undefined ? (
        <Block id="pk-value-due" title={t("due.title")}>
          {due && due.due > 0 ? (
            <>
              <p className="font-medium">
                {t("due.count", { count: due.due })}
              </p>
              <p className="text-sm text-pk-ink-muted">
                {t("due.minutes", { minutes: due.minutes })}
              </p>
              <Link href={member("/drills")} className={memberLinkClass}>
                {t("due.open")}
              </Link>
            </>
          ) : (
            <EmptyState
              compact
              headingLevel={3}
              icon="progress"
              title={due?.open ? t("due.clearTitle") : t("due.emptyTitle")}
              description={due?.open ? t("due.clearBody") : t("due.emptyBody")}
              action={
                <Link
                  href={member(due?.open ? "/drills" : "/interviews")}
                  className={memberLinkClass}
                >
                  {due?.open ? t("due.all") : t("due.start")}
                </Link>
              }
            />
          )}
        </Block>
      ) : null}
      {saved !== undefined ? (
        <Block id="pk-value-companies" title={t("companies.title")}>
          {saved.length > 0 ? (
            <>
              <ul className="flex flex-col divide-y divide-pk-line">
                {saved.map((company) => (
                  <li
                    key={company.slug}
                    className="flex flex-wrap items-baseline justify-between gap-x-3 py-1"
                  >
                    <Link
                      href={prefixLocale(
                        `${PREPKIT_PATHS.companyPolicies}#${companyAnchor(company.slug)}`,
                        locale,
                      )}
                      className="min-h-11 content-center font-medium hover:underline"
                    >
                      <bdi>{company.name}</bdi>
                    </Link>
                    <span className="text-sm text-pk-ink-muted">
                      {tp(`allowsAI.${company.allowsAI}`)}
                    </span>
                  </li>
                ))}
              </ul>
              {data.companyAlerts ? (
                <p className="text-sm" data-company-alerts>
                  {t(`companies.alerts.${data.companyAlerts}`)}{" "}
                  <Link
                    href={member("/settings")}
                    className="underline underline-offset-4"
                  >
                    {t("companies.alertsChange")}
                  </Link>
                </p>
              ) : null}
              <Link
                href={member("/saved?type=company")}
                className={memberLinkClass}
              >
                {t("companies.all")}
              </Link>
            </>
          ) : (
            <EmptyState
              compact
              headingLevel={3}
              icon="bookmark"
              title={t("companies.emptyTitle")}
              description={t("companies.emptyBody")}
              action={
                <Link
                  href={prefixLocale(PREPKIT_PATHS.companyPolicies, locale)}
                  className={memberLinkClass}
                >
                  {t("companies.browse")}
                </Link>
              }
            />
          )}
        </Block>
      ) : null}
    </div>
  );
}
