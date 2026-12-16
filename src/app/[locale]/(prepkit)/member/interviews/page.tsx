import { LocaleMessages } from "@/components/locale-messages";
import { newsletterSignupProps } from "@/components/prepkit/growth/newsletter-section";
import { NewsletterSignup } from "@/components/prepkit/growth/newsletter-signup";
import { PracticeLoader } from "@/components/prepkit/interview/loader";
import { PracticeSkeleton } from "@/components/prepkit/interview/practice-skeleton";
import {
  ShellPageHeader,
  pkTextLinkClass,
} from "@/components/prepkit/shell/page-header";
import { QueryProviders } from "@/components/query-providers";
import { parseLocale, prefixLocale } from "@/lib/i18n/config";
import { practiceClientMessages } from "@/lib/i18n/practice-messages";
import { isFeatureOn } from "@/lib/prepkit/features";
import { legalPath } from "@/lib/prepkit/legal";
import { listingSlug } from "@/lib/prepkit/listings";
import { prepkitMetadata } from "@/lib/prepkit/metadata";
import { PREPKIT_PATHS } from "@/lib/prepkit/navigation";
import type {
  PracticeQuestion,
  PracticeQuestionNotice,
} from "@/lib/prepkit/question-modes";
import { parsePracticeQuery } from "@/lib/prepkit/roadmap-practice";
import { createTRPCApi } from "@/lib/trpc/server-caller";
import { getShellViewer } from "@/server/prepkit/shell-viewer";
import type { Metadata } from "next";
import {
  getMessages,
  getTranslations,
  setRequestLocale,
} from "next-intl/server";
import Link from "next/link";
import { Suspense } from "react";

type Props = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const locale = parseLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "prepkit.practice" });
  return prepkitMetadata({
    locale,
    path: "/member/interviews",
    title: t("title"),
    description: t("positioning"),
    visibility: "private",
  });
}
export default async function PracticePage({ params, searchParams }: Props) {
  const locale = parseLocale((await params).locale);
  setRequestLocale(locale);
  const viewer = await getShellViewer();
  if (viewer.status !== "member") return null;
  const t = await getTranslations({ locale, namespace: "prepkit.practice" });
  const legal = await getTranslations({ locale, namespace: "prepkit.legal" });
  const query = await searchParams;
  // Prompt 64 P0-5: `track` (or `mode`) and a registry `role` id, parsed
  // with zod; unknown values, and older `?role=<roadmap title>` links, fall
  // back to the default picker.
  const practice = parsePracticeQuery(query);
  const roles = await getTranslations({
    locale,
    namespace: "prepkit.registries.roles",
  });
  const messages = await getMessages({ locale });
  const features = {
    targetedPrep: isFeatureOn("targetedPrep"),
    aiRounds: isFeatureOn("aiRounds"),
    weaknessLoop: isFeatureOn("weaknessLoop"),
  };
  const newsletter = await newsletterSignupProps({
    locale,
    surface: "interview_report",
    compact: true,
  });
  const api = await createTRPCApi();
  const companies = await api.companyQuestions
    .companies({ limit: 100 })
    .catch(() => []);
  // Prompt 61 P2.3: `?question=<slug>` preselects an approved, mode-mapped
  // catalog question after a server check. Anything else falls back to the
  // picker with a notice that names nothing about the requested slug.
  let question: PracticeQuestion | null = null;
  let questionNotice: PracticeQuestionNotice | null = null;
  if (query.question !== undefined) {
    const slug = listingSlug.safeParse(query.question);
    const checked = slug.success
      ? await api.companyQuestions
          .practiceQuestion({ slug: slug.data, locale })
          .catch(() => ({ status: "unavailable" as const }))
      : { status: "unavailable" as const };
    if (checked.status === "ok") question = checked.question;
    else questionNotice = checked.status;
  }
  return (
    <div className="mx-auto w-full max-w-pk-page">
      <LocaleMessages
        locale={locale}
        messages={practiceClientMessages(messages, features)}
      >
        <QueryProviders>
          <ShellPageHeader
            title={t("title")}
            description={t("wizard.subtitle")}
            link={
              <Link
                href={prefixLocale(
                  `${PREPKIT_PATHS.member}/interviews/history`,
                  locale,
                )}
                className={pkTextLinkClass}
              >
                {t("historyLink")}
              </Link>
            }
          />
          {questionNotice ? (
            <p
              role="status"
              className="mb-5 rounded-pk-lg border border-pk-line bg-pk-sunken p-4 text-sm text-pk-ink"
            >
              {t(`questionNotice.${questionNotice}`)}{" "}
              <Link
                href={prefixLocale(PREPKIT_PATHS.questions, locale)}
                className="font-medium text-pk-accent-text underline underline-offset-4 hover:no-underline"
              >
                {t("browseQuestions")}
              </Link>
            </p>
          ) : null}
          <div className="min-w-0" data-practice-route-shell>
            <Suspense fallback={<PracticeSkeleton label={t("loading")} />}>
              <PracticeLoader
                locale={locale}
                owner={viewer.userId}
                companies={companies.map((item) => ({
                  id: item.id,
                  slug: item.slug,
                  name: item.name,
                  allowsAI: item.allowsAI,
                  policyStale: item.policyStale,
                  verificationStatus: item.verificationStatus,
                  policySourceUrl: item.policySourceUrl,
                  sourcePublishedAt: item.sourcePublishedAt.toISOString(),
                  verifiedAt: item.verifiedAt
                    ? new Date(item.verifiedAt).toISOString()
                    : null,
                }))}
                noticeLinks={(
                  ["byok", "acceptable-use", "ai-policy"] as const
                ).map((slug) => ({
                  href: prefixLocale(legalPath(slug), locale),
                  label: legal(`pages.${slug}.title`),
                }))}
                company={typeof query.company === "string" ? query.company : ""}
                role={practice.role ? roles(practice.role) : ""}
                reportFooter={<NewsletterSignup {...newsletter} />}
                initialMode={question?.mode ?? practice.mode}
                question={question}
                landingDraft={query.draft === "1"}
                jobs={features.targetedPrep}
                rounds={features.aiRounds}
                drills={features.weaknessLoop}
              />
            </Suspense>
          </div>
        </QueryProviders>
      </LocaleMessages>
    </div>
  );
}
