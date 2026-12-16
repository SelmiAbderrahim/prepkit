import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import Link from "next/link";

import { PkButton, pkButtonVariants } from "@/components/prepkit/button";
import { StatePanel } from "@/components/prepkit/state-panel";
import { parseLocale, prefixLocale } from "@/lib/i18n/config";
import { prepkitMetadata } from "@/lib/prepkit/metadata";
import { verifyNotificationToken } from "@/server/prepkit/notification-tokens";

type Props = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const locale = parseLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({
    locale,
    namespace: "prepkit.notifications.unsubscribe",
  });
  return prepkitMetadata({
    locale,
    path: "/notifications/unsubscribe",
    title: t("title"),
    description: t("body"),
    visibility: "private",
    noReferrer: true,
  });
}

/**
 * The unsubscribe link in a notification email (prompt 67). It needs no
 * sign-in and no JavaScript: one button posts the signed token. Opening the
 * page changes nothing, so a mail scanner that follows links cannot
 * unsubscribe anyone.
 */
export default async function NotificationUnsubscribePage({
  params,
  searchParams,
}: Props) {
  const locale = parseLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({
    locale,
    namespace: "prepkit.notifications.unsubscribe",
  });
  const query = await searchParams;
  const token = typeof query.token === "string" ? query.token : "";
  const payload = token ? verifyNotificationToken(token) : null;
  const state =
    query.state === "done" || query.state === "error"
      ? query.state
      : payload
        ? "ready"
        : "invalid";
  const settings = (
    <Link
      href={prefixLocale("/member/settings", locale)}
      className={pkButtonVariants({ variant: "secondary" })}
    >
      {t("settings")}
    </Link>
  );
  return (
    <main
      id="main-content"
      tabIndex={-1}
      className="mx-auto w-full max-w-pk-prose space-y-6 px-4 py-8 outline-none sm:px-6"
    >
      <h1 className="text-2xl font-semibold tracking-tight">{t("title")}</h1>
      {state === "ready" && payload ? (
        <form
          method="post"
          action={`/api/prepkit/notifications/unsubscribe?token=${encodeURIComponent(token)}`}
          className="space-y-4"
        >
          <input type="hidden" name="page" value="1" />
          <input type="hidden" name="locale" value={locale} />
          <p>{t(`scopes.${payload.c}`)}</p>
          <p className="text-sm text-pk-ink-muted">{t("body")}</p>
          <PkButton type="submit">{t("confirm")}</PkButton>
        </form>
      ) : (
        <StatePanel
          kind={state === "done" ? "recovery" : "error"}
          live
          title={t(`states.${state === "ready" ? "invalid" : state}.title`)}
          body={t(`states.${state === "ready" ? "invalid" : state}.body`)}
          primaryAction={settings}
        />
      )}
    </main>
  );
}
