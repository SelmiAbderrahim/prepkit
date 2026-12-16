import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import { LazyFavoriteToggle } from "@/components/prepkit/detail/lazy-favorite-toggle";
import {
  GapPlanner,
  JobDataActions,
  JobDateForm,
  QuestionPlanner,
  RoundStarter,
} from "@/components/prepkit/jobs/job-actions";
import { MemberMessages } from "@/components/prepkit/member/member-messages";
import { formatMemberDate } from "@/components/prepkit/member/shared";
import { ShellPageHeader } from "@/components/prepkit/shell/page-header";
import {
  SectionBreadcrumb,
  jobsTitle,
} from "@/components/prepkit/shell/section-breadcrumb";
import { parseLocale, prefixLocale } from "@/lib/i18n/config";
import { isFeatureOn } from "@/lib/prepkit/features";
import { roundModes } from "@/lib/prepkit/jobs";
import { prepkitMetadata } from "@/lib/prepkit/metadata";
import { createTRPCApi } from "@/lib/trpc/server-caller";
import { getShellViewer } from "@/server/prepkit/shell-viewer";

type Props = {
  params: Promise<{ locale: string; id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale: raw, id } = await params;
  const locale = parseLocale(raw);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "prepkit.jobs.page" });
  return prepkitMetadata({
    locale,
    path: `/member/jobs/${UUID.test(id) ? id : ""}`,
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

/** One saved job: brief, questions, rounds, gap plan and dated plan (J.14). */
export default async function JobPage({ params, searchParams }: Props) {
  const { locale: raw, id } = await params;
  const locale = parseLocale(raw);
  setRequestLocale(locale);
  if (!isFeatureOn("targetedPrep") || !UUID.test(id)) notFound();
  const viewer = await getShellViewer();
  if (viewer.status !== "member") return null;
  const query = await searchParams;
  const data = await (await createTRPCApi()).jobs
    .read({ jobId: id })
    .catch(() => null);
  if (!data) notFound();
  const t = await getTranslations({ locale, namespace: "prepkit.jobs.page" });
  const tb = await getTranslations({ locale, namespace: "prepkit.jobs.brief" });
  const tg = await getTranslations({ locale, namespace: "prepkit.jobs.gaps" });
  const ti = await getTranslations({ locale, namespace: "prepkit.interview" });
  const { job, rounds, links } = data;
  const modes = job.questionSet ? roundModes(job.questionSet) : [];
  const reported = rounds.some((round) => round.reported);
  const date = (value: string) =>
    formatMemberDate(locale, `${value}T00:00:00Z`) ?? value;
  const member = (path: string) => prefixLocale(`/member${path}`, locale);
  return (
    <MemberMessages locale={locale} sections={["jobs", "detail"]}>
      <ShellPageHeader
        eyebrow={
          await SectionBreadcrumb({
            locale,
            parent: { area: "member", id: "interviews" },
            via: [
              {
                name: await jobsTitle(locale),
                url: prefixLocale("/member/jobs", locale),
              },
            ],
            current: job.title,
            currentLang: "und",
          })
        }
        title={job.title}
        description={[
          job.companyName,
          job.interviewDate
            ? t("interviewOn", { date: date(job.interviewDate) })
            : t("noDate"),
        ]
          .filter(Boolean)
          .join(" · ")}
      />
      {/* Prompt 67 C.6: a job at a register company suggests watching it. */}
      {isFeatureOn("changeAlerts") && job.companyId && job.companyName ? (
        <aside
          aria-label={t("followCompany", { company: job.companyName })}
          className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-pk-lg border border-pk-line bg-pk-surface p-3 text-sm"
          data-job-follow-company
        >
          <p>{t("followCompanyBody", { company: job.companyName })}</p>
          <LazyFavoriteToggle
            locale={locale}
            targetType="company"
            targetId={job.companyId}
            title={job.companyName}
          />
        </aside>
      ) : null}
      {query.created === "1" ? (
        <p
          role="status"
          className="mb-4 rounded-pk bg-pk-accent-soft p-3 text-sm"
        >
          {t("created")}
        </p>
      ) : null}
      <div className="space-y-6" data-job-page={job.id}>
        <Section id="pk-job-brief" title={t("brief")}>
          {!job.includesResumeLines ? (
            <p className="text-sm text-pk-ink-muted">{tb("noResumeStored")}</p>
          ) : null}
          <ol className="space-y-3">
            {job.brief.requirements.map((item) => (
              <li key={item.id} className="space-y-1">
                <p className="font-medium" dir="auto">
                  {item.text}{" "}
                  <span className="text-sm font-normal text-pk-ink-muted">
                    {tb(item.importance)}
                  </span>
                </p>
                <blockquote
                  dir="auto"
                  className="whitespace-pre-wrap break-words border-s-2 border-pk-line-strong ps-3 text-sm text-pk-ink-muted"
                >
                  {item.quote}
                </blockquote>
                {item.resumeQuote ? (
                  <blockquote
                    dir="auto"
                    className="whitespace-pre-wrap break-words border-s-2 border-pk-accent ps-3 text-sm"
                  >
                    {item.resumeQuote}
                  </blockquote>
                ) : null}
              </li>
            ))}
          </ol>
          <JobDateForm jobId={job.id} value={job.interviewDate} />
        </Section>

        <Section id="pk-job-questions" title={t("questions")}>
          {job.questionSet ? (
            <>
              <ol className="list-decimal space-y-2 ps-5">
                {job.questionSet.questions.map((item) => (
                  <li key={item.id} className="space-y-0.5">
                    <p dir="auto">{item.text}</p>
                    <p className="text-xs text-pk-ink-muted">
                      {ti(`modes.${item.mode}`)} ·{" "}
                      {item.bankId ? t("fromBank") : t("generated")}
                    </p>
                  </li>
                ))}
              </ol>
              <h3 className="font-semibold">{t("startRound")}</h3>
              <RoundStarter
                locale={locale}
                owner={viewer.userId}
                jobId={job.id}
                title={job.title}
                modes={modes}
              />
            </>
          ) : (
            <QuestionPlanner
              locale={locale}
              owner={viewer.userId}
              jobId={job.id}
              brief={job.brief}
            />
          )}
          {rounds.length ? (
            <>
              <h3 className="font-semibold">{t("rounds")}</h3>
              <ul className="space-y-1">
                {rounds.map((round) => (
                  <li key={round.id}>
                    <Link
                      href={member(`/interviews?session=${round.id}`)}
                      className="inline-flex min-h-11 items-center underline underline-offset-4"
                    >
                      {ti(`modes.${round.mode}`)} ·{" "}
                      {round.reported ? t("roundReport") : t("roundOpen")}
                    </Link>
                  </li>
                ))}
              </ul>
            </>
          ) : null}
        </Section>

        <Section id="pk-job-gaps" title={tg("title")}>
          {job.gapPlan ? (
            <>
              <ol className="space-y-4">
                {job.gapPlan.gaps.map((gap) => {
                  const requirement = job.brief.requirements.find(
                    (item) => item.id === gap.requirementId,
                  );
                  return (
                    <li
                      key={gap.id}
                      className="space-y-2 rounded-pk border border-pk-line p-4"
                    >
                      <p className="font-medium" dir="auto">
                        {gap.title}{" "}
                        <span className="text-sm font-normal text-pk-ink-muted">
                          {tg(`severity.${gap.severity}`)}
                        </span>
                      </p>
                      {requirement ? (
                        <blockquote
                          dir="auto"
                          className="border-s-2 border-pk-line-strong ps-3 text-sm text-pk-ink-muted"
                        >
                          {requirement.quote}
                        </blockquote>
                      ) : null}
                      <p className="text-sm">
                        {gap.evidence.kind === "answer" ? (
                          <>
                            {tg("evidence.answer")}{" "}
                            <q dir="auto">{gap.evidence.excerpt}</q>
                          </>
                        ) : (
                          tg(`evidence.${gap.evidence.kind}`)
                        )}
                      </p>
                      <p className="text-sm" dir="auto">
                        {gap.explanation}
                      </p>
                      <ul className="list-disc space-y-1 ps-5 text-sm">
                        {gap.nextSteps.map((step) => {
                          const link = links[step.candidateId];
                          return link ? (
                            <li key={step.candidateId}>
                              <Link
                                href={prefixLocale(link.href, locale)}
                                className="underline underline-offset-4"
                              >
                                {link.kind === "drill" ? (
                                  tg("drill", {
                                    dimension: ti(`rubric.${link.title}`),
                                  })
                                ) : (
                                  <bdi>{link.title}</bdi>
                                )}
                              </Link>{" "}
                              <span dir="auto">{step.why}</span>
                            </li>
                          ) : null;
                        })}
                      </ul>
                    </li>
                  );
                })}
              </ol>
              {job.gapPlan.more.length ? (
                <div className="space-y-2" data-job-gaps-more>
                  <p className="font-medium">
                    {tg("more", { count: job.gapPlan.more.length })}
                  </p>
                  <ul className="list-disc ps-5 text-sm">
                    {job.gapPlan.more.map((gap) => (
                      <li key={gap.requirementId} dir="auto">
                        {gap.title} · {tg(`severity.${gap.severity}`)}
                      </li>
                    ))}
                  </ul>
                  <p className="text-sm text-pk-ink-muted">
                    {tg("regenerate")}
                  </p>
                </div>
              ) : null}
            </>
          ) : (
            <p className="text-sm text-pk-ink-muted">
              {reported ? tg("ready") : tg("needRound")}
            </p>
          )}
          {reported ? (
            <GapPlanner
              locale={locale}
              owner={viewer.userId}
              jobId={job.id}
              hasPlan={Boolean(job.gapPlan)}
            />
          ) : null}
        </Section>

        {job.interviewDate && job.gapPlan ? (
          <Section id="pk-job-dated" title={t("dated")}>
            {data.datedPlan ? (
              <ol className="space-y-3">
                {data.datedPlan.map((day) => (
                  <li key={day.date}>
                    <p className="font-medium">{date(day.date)}</p>
                    <ul className="list-disc ps-5 text-sm">
                      {day.items.length === 0 ? <li>{t("rest")}</li> : null}
                      {day.items.map((item) => (
                        <li
                          key={
                            item.kind === "step"
                              ? `${item.gapId}-${item.candidateId}`
                              : item.kind
                          }
                          dir="auto"
                        >
                          {item.kind === "step"
                            ? `${item.title}: ${links[item.candidateId]?.kind === "drill" ? tg("drill", { dimension: ti(`rubric.${links[item.candidateId]?.title}`) }) : (links[item.candidateId]?.title ?? "")}`
                            : t(`dayItem.${item.kind}`)}
                        </li>
                      ))}
                    </ul>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="text-sm text-pk-ink-muted" data-job-dated-note>
                {t("datedLater")}
              </p>
            )}
          </Section>
        ) : null}

        <Section id="pk-job-data" title={t("data")}>
          <p className="text-sm text-pk-ink-muted">
            {t("stored", {
              date: formatMemberDate(locale, job.consentAt) ?? "",
            })}
          </p>
          <JobDataActions jobId={job.id} locale={locale} />
        </Section>
      </div>
    </MemberMessages>
  );
}
