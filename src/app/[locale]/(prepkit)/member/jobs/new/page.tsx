import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";

import { JobSetup } from "@/components/prepkit/jobs/job-setup";
import { MemberMessages } from "@/components/prepkit/member/member-messages";
import { ShellPageHeader } from "@/components/prepkit/shell/page-header";
import {
  SectionBreadcrumb,
  jobsTitle,
} from "@/components/prepkit/shell/section-breadcrumb";
import { parseLocale, prefixLocale } from "@/lib/i18n/config";
import { isFeatureOn } from "@/lib/prepkit/features";
import { prepkitMetadata } from "@/lib/prepkit/metadata";
import { createTRPCApi } from "@/lib/trpc/server-caller";
import { getShellViewer } from "@/server/prepkit/shell-viewer";

type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const locale = parseLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "prepkit.jobs.setup" });
  return prepkitMetadata({
    locale,
    path: "/member/jobs/new",
    title: t("title"),
    description: t("description"),
    visibility: "private",
  });
}

/** Prepare for a specific job (prompt 67, J.3 to J.8). */
export default async function NewJobPage({ params }: Props) {
  const locale = parseLocale((await params).locale);
  setRequestLocale(locale);
  if (!isFeatureOn("targetedPrep")) notFound();
  const viewer = await getShellViewer();
  if (viewer.status !== "member") return null;
  const t = await getTranslations({ locale, namespace: "prepkit.jobs.setup" });
  const companies = await (await createTRPCApi()).companyQuestions
    .companies({ limit: 100 })
    .catch(() => []);
  return (
    <>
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
            current: t("title"),
          })
        }
        title={t("title")}
        description={t("description")}
      />
      <MemberMessages locale={locale} sections={["jobs", "companies"]}>
        <JobSetup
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
        />
      </MemberMessages>
    </>
  );
}
