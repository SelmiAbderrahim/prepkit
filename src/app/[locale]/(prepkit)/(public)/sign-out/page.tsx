import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import Link from "next/link";

import { AccountFrame } from "@/components/prepkit/account/account-frame";
import { SignOutPanel } from "@/components/prepkit/account/sign-out-panel";
import { pkButtonVariants } from "@/components/prepkit/button";
import { StatePanel } from "@/components/prepkit/state-panel";
import { parseLocale, prefixLocale } from "@/lib/i18n/config";
import { prepkitMetadata } from "@/lib/prepkit/metadata";
import { PREPKIT_PATHS, authFlowHref, homePathFor } from "@/lib/prepkit/shell";
import { getShellViewer } from "@/server/prepkit/shell-viewer";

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
    namespace: "prepkit.account.signOut",
  });
  return prepkitMetadata({
    locale,
    path: PREPKIT_PATHS.signOut,
    title: t("metaTitle"),
    description: t("metaDescription"),
    visibility: "private",
  });
}

export default async function SignOutPage({ params, searchParams }: Props) {
  const { locale: raw } = await params;
  const locale = parseLocale(raw);
  setRequestLocale(locale);
  const done = (await searchParams).done === "1";
  const [t, viewer] = await Promise.all([
    getTranslations({ locale, namespace: "prepkit.account.signOut" }),
    getShellViewer(),
  ]);
  const searchLink = (
    <Link
      href={prefixLocale(PREPKIT_PATHS.search, locale)}
      className={pkButtonVariants({ variant: "secondary" })}
    >
      {t("browse")}
    </Link>
  );

  if (viewer.status !== "member") {
    return (
      <AccountFrame title={done ? t("doneTitle") : t("notSignedInTitle")}>
        <StatePanel
          kind="recovery"
          live={done}
          title={done ? t("doneBody") : t("notSignedInBody")}
          primaryAction={
            <Link
              href={authFlowHref(locale, PREPKIT_PATHS.signIn, null)}
              className={pkButtonVariants()}
            >
              {t("signInAgain")}
            </Link>
          }
          secondaryAction={searchLink}
        />
      </AccountFrame>
    );
  }

  return (
    <AccountFrame title={t("title")} intro={<p>{t("intro")}</p>}>
      <SignOutPanel locale={locale} />
      <Link
        href={homePathFor(locale)}
        className={pkButtonVariants({ variant: "ghost" })}
      >
        {t("stay")}
      </Link>
    </AccountFrame>
  );
}
