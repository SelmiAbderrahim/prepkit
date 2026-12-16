import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { AccountFrame } from "@/components/prepkit/account/account-frame";
import { SentPanel } from "@/components/prepkit/account/sent-panel";
import { parseLocale } from "@/lib/i18n/config";
import { prepkitMetadata } from "@/lib/prepkit/metadata";
import { PREPKIT_PATHS, safeReturnPath } from "@/lib/prepkit/shell";

type Props = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale: raw } = await params;
  const locale = parseLocale(raw);
  setRequestLocale(locale);
  const t = await getTranslations({
    locale,
    namespace: "prepkit.account.sent",
  });
  return prepkitMetadata({
    locale,
    path: PREPKIT_PATHS.signInSent,
    title: t("metaTitle"),
    description: t("metaDescription"),
    visibility: "utility",
  });
}

/**
 * Shown after every request, whether or not the address has an account, so
 * the screen reveals nothing about registration.
 */
export default async function SignInSentPage({ params, searchParams }: Props) {
  const { locale: raw } = await params;
  const locale = parseLocale(raw);
  setRequestLocale(locale);
  const next = safeReturnPath((await searchParams).next, locale);
  const t = await getTranslations({
    locale,
    namespace: "prepkit.account.sent",
  });
  return (
    <AccountFrame title={t("title")} intro={<p>{t("intro")}</p>}>
      <SentPanel locale={locale} next={next} />
    </AccountFrame>
  );
}
