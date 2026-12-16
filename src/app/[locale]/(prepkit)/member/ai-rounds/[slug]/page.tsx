import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import Link from "next/link";
import { notFound } from "next/navigation";

import { MemberMessages } from "@/components/prepkit/member/member-messages";
import { RoundScreen } from "@/components/prepkit/rounds/round-screen";
import { ShellPageHeader } from "@/components/prepkit/shell/page-header";
import { SectionBreadcrumb } from "@/components/prepkit/shell/section-breadcrumb";
import { parseLocale, prefixLocale } from "@/lib/i18n/config";
import { isFeatureOn } from "@/lib/prepkit/features";
import { prepkitMetadata } from "@/lib/prepkit/metadata";
import { db } from "@/server/db/client";
import { scenarioLibrary } from "@/server/prepkit/scenarios";
import { getShellViewer } from "@/server/prepkit/shell-viewer";

type Props = { params: Promise<{ locale: string; slug: string }> };
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale: raw, slug } = await params;
  const locale = parseLocale(raw);
  setRequestLocale(locale);
  const t = await getTranslations({
    locale,
    namespace: "prepkit.rounds.library",
  });
  return prepkitMetadata({
    locale,
    path: `/member/ai-rounds/${SLUG.test(slug) ? slug : ""}`,
    title: t("metaTitle"),
    description: t("metaDescription"),
    visibility: "private",
  });
}

/** One AI-allowed round (prompt 67 R.6 to R.9, R.12). */
export default async function RoundPage({ params }: Props) {
  const { locale: raw, slug } = await params;
  const locale = parseLocale(raw);
  setRequestLocale(locale);
  if (!isFeatureOn("aiRounds") || !SLUG.test(slug)) notFound();
  const viewer = await getShellViewer();
  if (viewer.status !== "member") return null;
  const item = (await scenarioLibrary(db, locale)).find(
    (row) => row.slug === slug,
  );
  if (!item) notFound();
  const t = await getTranslations({
    locale,
    namespace: "prepkit.rounds.library",
  });
  return (
    <MemberMessages locale={locale} sections={["rounds", "jobs", "reportFoot"]}>
      <ShellPageHeader
        eyebrow={
          await SectionBreadcrumb({
            locale,
            parent: { area: "member", id: "interviews" },
            current: item.title,
          })
        }
        title={item.title}
        description={t(`modes.${item.mode}`)}
        actions={
          <Link
            href={prefixLocale("/ai-rounds", locale)}
            className="inline-flex min-h-11 items-center font-medium text-pk-accent-text underline underline-offset-4"
          >
            {t("back")}
          </Link>
        }
      />
      <p
        role="note"
        className="mb-4 rounded-pk border border-pk-line bg-pk-sunken p-3 text-sm"
      >
        {t("recruiterNotice")}
      </p>
      <RoundScreen
        locale={locale}
        owner={viewer.userId}
        slug={slug}
        drills={isFeatureOn("weaknessLoop")}
      />
    </MemberMessages>
  );
}
