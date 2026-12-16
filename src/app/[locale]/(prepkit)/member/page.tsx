import { MessageSquareText, Search, Settings } from "lucide-react";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import Link from "next/link";
import type * as React from "react";

import { CompanyChangeNotice } from "@/components/prepkit/company-changes/change-notice";
import { GuideOverviewLink } from "@/components/prepkit/guide/guide-overview-link";
import { DashboardSections } from "@/components/prepkit/member/dashboard-view";
import { ValueBlocks } from "@/components/prepkit/member/value-blocks";
import { ShellPageHeader } from "@/components/prepkit/shell/page-header";
import { parseLocale, prefixLocale } from "@/lib/i18n/config";
import { prepkitMetadata } from "@/lib/prepkit/metadata";
import { PREPKIT_PATHS } from "@/lib/prepkit/shell";
import { createTRPCApi } from "@/lib/trpc/server-caller";
import { getShellViewer } from "@/server/prepkit/shell-viewer";

type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale: raw } = await params;
  const locale = parseLocale(raw);
  setRequestLocale(locale);
  const t = await getTranslations({
    locale,
    namespace: "prepkit.member.dashboard",
  });
  return prepkitMetadata({
    locale,
    path: PREPKIT_PATHS.member,
    title: t("metaTitle"),
    description: t("metaDescription"),
    visibility: "private",
  });
}

function Shortcut({
  href,
  icon,
  title,
  body,
}: {
  href: string;
  icon: React.ReactNode;
  title: string;
  body: string;
}) {
  return (
    <li>
      <Link
        href={href}
        className="group flex h-full min-h-11 min-w-0 items-start gap-3 rounded-pk-lg border border-pk-line bg-pk-surface p-4 shadow-pk-sm hover:border-pk-line-strong"
      >
        <span
          aria-hidden
          className="inline-flex size-9 shrink-0 items-center justify-center rounded-pk bg-pk-accent-soft text-pk-accent-text [&_svg]:size-4"
        >
          {icon}
        </span>
        {/* Title and a one-line description; long translations wrap. */}
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="break-words font-medium leading-snug text-pk-ink group-hover:underline">
            {title}
          </span>
          <span className="break-words text-sm text-pk-ink-muted">{body}</span>
        </span>
      </Link>
    </li>
  );
}

export default async function MemberDashboardPage({ params }: Props) {
  const { locale: raw } = await params;
  const locale = parseLocale(raw);
  setRequestLocale(locale);
  const viewer = await getShellViewer();
  if (viewer.status !== "member") return null;
  const [t, blocks] = await Promise.all([
    getTranslations({ locale, namespace: "prepkit.member.dashboard" }),
    // Prompt 67: a failed read hides the blocks; the sections below stay.
    createTRPCApi()
      .then((api) => api.account.valueBlocks())
      .catch(() => null),
  ]);
  const tg = await getTranslations({
    locale,
    namespace: "prepkit.guide.overview",
  });
  const name = viewer.name.trim();

  return (
    <>
      <ShellPageHeader
        title={name ? t("titleNamed", { name }) : t("title")}
        description={t("description")}
      />
      {blocks?.savedCompanies !== undefined ? (
        <CompanyChangeNotice
          locale={locale}
          emailed={blocks.companyAlerts === "each"}
        />
      ) : null}
      <div className="mb-8">
        {blocks ? <ValueBlocks locale={locale} data={blocks} /> : null}
        <DashboardSections locale={locale} />
      </div>
      <section aria-labelledby="pk-shortcuts" className="pk-shortcuts">
        <h2
          id="pk-shortcuts"
          className="mb-3 text-base font-semibold text-pk-ink"
        >
          {t("shortcutsHeading")}
        </h2>
        <ul className="pk-shortcuts-grid">
          <Shortcut
            href={prefixLocale(PREPKIT_PATHS.search, locale)}
            icon={<Search />}
            title={t("searchTitle")}
            body={t("searchBody")}
          />
          <Shortcut
            href={prefixLocale(`${PREPKIT_PATHS.member}/interviews`, locale)}
            icon={<MessageSquareText />}
            title={t("practiceTitle")}
            body={t("practiceBody")}
          />
          <Shortcut
            href={prefixLocale(`${PREPKIT_PATHS.member}/settings`, locale)}
            icon={<Settings />}
            title={t("settingsTitle")}
            body={t("settingsBody")}
          />
        </ul>
      </section>
      {/* Prompt 71 P7.4: the way into "Guide me" from the overview. */}
      <p className="mt-6 text-sm text-pk-ink-muted" data-guide-overview-note>
        {tg("body")}{" "}
        <GuideOverviewLink
          href={prefixLocale(PREPKIT_PATHS.help, locale)}
          label={tg("link")}
        />
      </p>
    </>
  );
}
