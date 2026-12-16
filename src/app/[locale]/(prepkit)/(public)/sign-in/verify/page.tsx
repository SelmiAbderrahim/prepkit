import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import Link from "next/link";

import { AccountFrame } from "@/components/prepkit/account/account-frame";
import {
  ContinueSignInLink,
  UsedLinkHint,
} from "@/components/prepkit/account/verify-leaves";
import { pkButtonVariants } from "@/components/prepkit/button";
import { StatePanel } from "@/components/prepkit/state-panel";
import { parseLocale } from "@/lib/i18n/config";
import {
  isMagicLinkTokenShape,
  magicLinkConsumeHref,
  returnPathFromQuery,
  verifyScreenFor,
} from "@/lib/prepkit/account-access";
import { prepkitMetadata } from "@/lib/prepkit/metadata";
import {
  PREPKIT_PATHS,
  authFlowHref,
  landingPathFor,
} from "@/lib/prepkit/shell";
import { readMagicLinkTokenState } from "@/server/prepkit/magic-link-state";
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
    namespace: "prepkit.account.verify",
  });
  return prepkitMetadata({
    locale,
    path: PREPKIT_PATHS.signInVerify,
    title: t("metaTitle"),
    description: t("metaDescription"),
    visibility: "private",
    // The URL carries a sign-in token; never leak it through Referer.
    noReferrer: true,
  });
}

/**
 * Landing page for the emailed link. The GET never consumes the token, so a
 * mail scanner that only fetches links cannot burn it. In a visible browser
 * tab the page continues on its own; "Continue" stays as the fallback. A
 * visitor who is already signed in must choose, because continuing replaces
 * the current session. It reads token state without revealing the email.
 */
export default async function VerifyPage({ params, searchParams }: Props) {
  const { locale: raw } = await params;
  const locale = parseLocale(raw);
  setRequestLocale(locale);
  const query = await searchParams;
  const tokenRaw = typeof query.token === "string" ? query.token : null;
  const token = isMagicLinkTokenShape(tokenRaw) ? tokenRaw : null;
  const next = returnPathFromQuery(query, locale);
  const failed = query.state === "failed";
  const [t, viewer] = await Promise.all([
    getTranslations({ locale, namespace: "prepkit.account.verify" }),
    getShellViewer(),
  ]);
  const state = token && !failed ? await readMagicLinkTokenState(token) : null;
  const screen = verifyScreenFor({
    state,
    failed,
    signedIn: viewer.status === "member",
  });
  const newLinkHref = authFlowHref(locale, PREPKIT_PATHS.signIn, next);

  if (screen === "consume" && token) {
    const auto = viewer.status !== "member";
    return (
      <AccountFrame
        title={t("consumeTitle")}
        intro={<p>{auto ? t("autoBody") : t("consumeBody")}</p>}
      >
        <ContinueSignInLink
          href={magicLinkConsumeHref(locale, token, next)}
          token={token}
          label={t("continue")}
          pendingLabel={t("continuing")}
          auto={auto}
        />
        {auto ? null : (
          <p className="text-xs text-pk-ink-muted">{t("consumeNote")}</p>
        )}
      </AccountFrame>
    );
  }

  if (screen === "alreadyUsed" && viewer.status === "member") {
    return (
      <AccountFrame title={t("alreadyUsedTitle")}>
        <StatePanel
          kind="recovery"
          title={t("alreadyUsedSignedIn")}
          primaryAction={
            <Link
              href={landingPathFor(next, locale)}
              className={pkButtonVariants()}
            >
              {t("goOn")}
            </Link>
          }
        />
      </AccountFrame>
    );
  }

  const copy =
    screen === "expired"
      ? {
          kind: "expired" as const,
          title: t("expiredTitle"),
          body: t("expiredBody"),
        }
      : screen === "unavailable"
        ? {
            kind: "error" as const,
            title: t("unavailableTitle"),
            body: t("unavailableBody"),
          }
        : {
            kind: "error" as const,
            title: t("invalidTitle"),
            body: t("invalidBody"),
          };

  return (
    <AccountFrame title={copy.title}>
      <StatePanel
        kind={copy.kind}
        title={copy.body}
        primaryAction={
          screen === "unavailable" && token ? (
            <a
              href={authFlowHref(locale, PREPKIT_PATHS.signInVerify, next, {
                token,
              })}
              className={pkButtonVariants()}
            >
              {t("retry")}
            </a>
          ) : (
            <Link href={newLinkHref} className={pkButtonVariants()}>
              {t("newLink")}
            </Link>
          )
        }
      >
        {screen === "invalid" ? <UsedLinkHint token={token} /> : null}
      </StatePanel>
    </AccountFrame>
  );
}
