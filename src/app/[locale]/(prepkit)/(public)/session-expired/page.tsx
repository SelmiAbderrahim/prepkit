import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import Link from "next/link";

import { AccountFrame } from "@/components/prepkit/account/account-frame";
import { LocalWorkSummary } from "@/components/prepkit/account/local-work-summary";
import { pkButtonVariants } from "@/components/prepkit/button";
import { StatePanel } from "@/components/prepkit/state-panel";
import { parseLocale, prefixLocale, stripLocale } from "@/lib/i18n/config";
import { prepkitMetadata } from "@/lib/prepkit/metadata";
import {
  PREPKIT_PATHS,
  authFlowHref,
  landingPathFor,
  safeReturnPath,
} from "@/lib/prepkit/shell";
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
    namespace: "prepkit.account.expired",
  });
  return prepkitMetadata({
    locale,
    path: PREPKIT_PATHS.sessionExpired,
    title: t("metaTitle"),
    description: t("metaDescription"),
    visibility: "private",
  });
}

function isPrivatePath(path: string): boolean {
  const queryStart = path.indexOf("?");
  const bare = stripLocale(
    queryStart === -1 ? path : path.slice(0, queryStart),
  );
  return (
    bare === PREPKIT_PATHS.member || bare.startsWith(`${PREPKIT_PATHS.member}/`)
  );
}

/**
 * Session recovery. Work kept on this device is listed, and signing in
 * again returns to the page the member was on (validated, same origin).
 */
export default async function SessionExpiredPage({
  params,
  searchParams,
}: Props) {
  const { locale: raw } = await params;
  const locale = parseLocale(raw);
  setRequestLocale(locale);
  const next = safeReturnPath((await searchParams).next, locale);
  const [t, viewer] = await Promise.all([
    getTranslations({ locale, namespace: "prepkit.account.expired" }),
    getShellViewer(),
  ]);

  if (viewer.status === "member") {
    return (
      <AccountFrame title={t("restoredTitle")}>
        <StatePanel
          kind="recovery"
          title={t("restoredBody")}
          primaryAction={
            <Link
              href={landingPathFor(next, locale)}
              className={pkButtonVariants()}
            >
              {t("continue")}
            </Link>
          }
        />
      </AccountFrame>
    );
  }

  const browseHref =
    next && !isPrivatePath(next)
      ? next
      : prefixLocale(PREPKIT_PATHS.search, locale);

  return (
    <AccountFrame title={t("title")} intro={<p>{t("body")}</p>}>
      <LocalWorkSummary />
      <div className="flex flex-col gap-3 sm:flex-row">
        <Link
          href={authFlowHref(locale, PREPKIT_PATHS.signIn, next, {
            reason: "expired",
          })}
          className={pkButtonVariants({ size: "lg" })}
        >
          {t("signInAgain")}
        </Link>
        <Link
          href={browseHref}
          className={pkButtonVariants({ variant: "secondary", size: "lg" })}
        >
          {t("keepBrowsing")}
        </Link>
      </div>
    </AccountFrame>
  );
}
