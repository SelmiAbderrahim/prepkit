import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import Link from "next/link";
import { notFound } from "next/navigation";

import { pkButtonVariants } from "@/components/prepkit/button";
import { PrivacyView } from "@/components/prepkit/member/privacy-view";
import { ProgressView } from "@/components/prepkit/member/progress-view";
import { SavedView } from "@/components/prepkit/member/saved-view";
import { SettingsView } from "@/components/prepkit/member/settings-view";
import { ShellPageHeader } from "@/components/prepkit/shell/page-header";
import { StatePanel } from "@/components/prepkit/state-panel";
import { env } from "@/lib/env";
import { type Locale, parseLocale, prefixLocale } from "@/lib/i18n/config";
import { concealedMetadata, prepkitMetadata } from "@/lib/prepkit/metadata";
import { PREPKIT_PATHS, isMemberSection } from "@/lib/prepkit/shell";
import { getShellViewer } from "@/server/prepkit/shell-viewer";

type Props = {
  params: Promise<{ locale: string; section: string }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale: raw, section } = await params;
  const locale = parseLocale(raw);
  setRequestLocale(locale);
  if (!isMemberSection(section)) {
    const b = await getTranslations({
      locale,
      namespace: "prepkit.shell.boundary",
    });
    return concealedMetadata(b("notFoundTitle"));
  }
  const t = await getTranslations({ locale, namespace: "prepkit.member" });
  return prepkitMetadata({
    locale,
    path: `${PREPKIT_PATHS.member}/${section}`,
    title: t(`sections.${section}.title`),
    description: t(`sections.${section}.description`),
    visibility: "private",
  });
}

async function SupportSection({ locale }: { locale: Locale }) {
  const t = await getTranslations({
    locale,
    namespace: "prepkit.member.support",
  });
  const email = env.PREPKIT_SUPPORT_EMAIL;
  return email ? (
    <StatePanel
      kind="recovery"
      title={t("contactTitle")}
      body={t("contactBody")}
      primaryAction={
        <a href={`mailto:${email}`} className={pkButtonVariants()}>
          {t("emailUs")}
        </a>
      }
    />
  ) : (
    <StatePanel
      kind="unavailable"
      title={t("noContactTitle")}
      body={t("noContactBody")}
      primaryAction={
        <Link
          href={prefixLocale(PREPKIT_PATHS.member, locale)}
          className={pkButtonVariants()}
        >
          {t("backHome")}
        </Link>
      }
    />
  );
}

/**
 * Member area sections (prompt 37). Practice has its own static route
 * (`member/interviews`, prompt 35), which the router matches first; the
 * `interviews` branch here only links to it instead of duplicating the tool.
 */
export default async function MemberSectionPage({
  params,
  searchParams,
}: Props) {
  const { locale: raw, section } = await params;
  const locale = parseLocale(raw);
  setRequestLocale(locale);
  if (!isMemberSection(section)) notFound();
  const viewer = await getShellViewer();
  if (viewer.status !== "member") return null;
  const t = await getTranslations({ locale, namespace: "prepkit.member" });
  const query = (await searchParams) ?? {};

  // Forms and account pages read best in the narrow column; lists use the
  // shell's full data width.
  const narrow = section !== "saved" && section !== "progress";
  return (
    <div className={narrow ? "mx-auto w-full max-w-pk-page" : undefined}>
      <ShellPageHeader
        title={t(`sections.${section}.title`)}
        description={t(`sections.${section}.description`)}
      />
      {section === "saved" ? (
        <SavedView locale={locale} searchParams={query} />
      ) : null}
      {section === "progress" ? <ProgressView locale={locale} /> : null}
      {section === "settings" ? (
        <SettingsView
          locale={locale}
          email={viewer.email}
          savedNotice={query.saved === "preferences"}
          guideUserId={viewer.userId}
        />
      ) : null}
      {section === "privacy" ? (
        <PrivacyView locale={locale} email={viewer.email} />
      ) : null}
      {section === "support" ? <SupportSection locale={locale} /> : null}
      {section === "interviews" ? (
        <Link
          href={prefixLocale(`${PREPKIT_PATHS.member}/interviews`, locale)}
          className={pkButtonVariants()}
        >
          {t("sections.interviews.open")}
        </Link>
      ) : null}
    </div>
  );
}
