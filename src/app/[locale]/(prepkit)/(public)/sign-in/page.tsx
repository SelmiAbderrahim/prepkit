import { Bookmark, MessagesSquare, Route } from "lucide-react";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import Link from "next/link";
import type * as React from "react";

import { AccountFrame } from "@/components/prepkit/account/account-frame";
import { AccountMessages } from "@/components/prepkit/account/account-messages";
import { SignInCard } from "@/components/prepkit/account/sign-in-card";
import { socialSignInConfig } from "@/components/prepkit/account/social-sign-in";
import { pkButtonVariants } from "@/components/prepkit/button";
import { StatePanel } from "@/components/prepkit/state-panel";
import { parseLocale, prefixLocale } from "@/lib/i18n/config";
import { legalPath } from "@/lib/prepkit/legal";
import { prepkitMetadata } from "@/lib/prepkit/metadata";
import {
  PREPKIT_PATHS,
  landingPathFor,
  safeReturnPath,
} from "@/lib/prepkit/shell";
import { type SignInIntent, signInIntent } from "@/lib/prepkit/sign-in-intent";
import { enabledSocialProviders } from "@/server/auth/social-providers";
import { getShellViewer } from "@/server/prepkit/shell-viewer";

type Props = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

const REASONS = ["expired", "signedOut"] as const;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale: raw } = await params;
  const locale = parseLocale(raw);
  setRequestLocale(locale);
  const t = await getTranslations({
    locale,
    namespace: "prepkit.account.signIn",
  });
  return prepkitMetadata({
    locale,
    path: PREPKIT_PATHS.signIn,
    title: t("metaTitle"),
    description: t("metaDescription"),
    visibility: "utility",
  });
}

export default async function SignInPage({ params, searchParams }: Props) {
  const { locale: raw } = await params;
  const locale = parseLocale(raw);
  setRequestLocale(locale);
  const query = await searchParams;
  const next = safeReturnPath(query.next, locale);
  const reasonRaw = typeof query.reason === "string" ? query.reason : null;
  const reason = REASONS.find((item) => item === reasonRaw) ?? null;
  const intent = signInIntent(next);
  // Prompt 64 P1-6: "Create an account" lands here with `create=1`. The
  // magic link signs in or creates the account, so only the words change.
  const create = query.create === "1" && !intent;
  const [t, viewer] = await Promise.all([
    getTranslations({ locale, namespace: "prepkit.account.signIn" }),
    getShellViewer(),
  ]);

  if (viewer.status === "member") {
    return (
      <AccountFrame title={t("alreadyTitle")}>
        <StatePanel
          kind="recovery"
          title={t("alreadyBody")}
          primaryAction={
            <Link
              href={landingPathFor(next, locale)}
              className={pkButtonVariants()}
            >
              {t("continue")}
            </Link>
          }
          secondaryAction={
            <Link
              href={prefixLocale(PREPKIT_PATHS.signOut, locale)}
              className={pkButtonVariants({ variant: "secondary" })}
            >
              {t("useAnotherAccount")}
            </Link>
          }
        />
      </AccountFrame>
    );
  }

  const legal = await getTranslations({ locale, namespace: "prepkit.legal" });
  const legalLink = (slug: "terms" | "privacy") =>
    function LegalLink(chunks: React.ReactNode) {
      return (
        <a
          href={prefixLocale(legalPath(slug), locale)}
          className="font-medium text-pk-ink underline decoration-pk-ink/30 underline-offset-4 hover:decoration-pk-ink"
        >
          {chunks}
        </a>
      );
    };

  return (
    <main
      id="main-content"
      tabIndex={-1}
      className="relative isolate flex w-full flex-1 flex-col items-center px-4 py-12 outline-none sm:py-20"
    >
      <div
        aria-hidden
        className="pk-glow pointer-events-none absolute inset-x-0 top-0 -z-10 h-[32rem]"
      />
      {/* Prompt 70 N-6.1: the sign-in leaves read `prepkit.account`, which
          the root client bundle no longer carries. */}
      <AccountMessages>
        <div className="flex w-full max-w-[400px] flex-col gap-8">
          <div className="pk-frame rounded-pk-xl p-6 sm:p-9">
            <SignInCard
              locale={locale}
              next={next}
              header={
                <div className="flex flex-col gap-2">
                  <h1 className="text-2xl font-semibold leading-tight tracking-tight text-pk-ink">
                    {create ? t("createTitle") : t("title")}
                  </h1>
                  <p className="text-[0.9375rem] text-pk-ink-muted">
                    {create ? t("createIntro") : t("intro")}
                  </p>
                </div>
              }
              notes={
                reason || intent ? (
                  <div className="flex flex-col gap-3">
                    {reason ? (
                      <p className="rounded-pk border border-pk-info/30 bg-pk-info-soft p-3 text-sm text-pk-ink">
                        {t(`reason.${reason}`)}
                      </p>
                    ) : null}
                    {intent ? await IntentNote({ locale, intent }) : null}
                  </div>
                ) : null
              }
              social={
                await socialSignInConfig(locale, enabledSocialProviders())
              }
              legal={
                <p
                  className="text-xs leading-relaxed text-pk-ink-muted"
                  data-legal-placement="signIn"
                >
                  {legal.rich("ui.signIn", {
                    terms: legalLink("terms"),
                    privacy: legalLink("privacy"),
                  })}
                </p>
              }
            />
          </div>
          {await Benefits({ locale })}
        </div>
      </AccountMessages>
    </main>
  );
}

/**
 * Names the action that sent the visitor here, so the sign-in gate keeps
 * its context. Server-rendered
 * with the page, so it never shifts the form after hydration.
 */
async function IntentNote({
  locale,
  intent,
}: {
  locale: ReturnType<typeof parseLocale>;
  intent: SignInIntent;
}) {
  // Separate bindings keep every key visible to `pnpm i18n:references`.
  const t = await getTranslations({
    locale,
    namespace: "prepkit.account.signIn.intent",
  });
  const interview = await getTranslations({
    locale,
    namespace: "prepkit.interview",
  });
  let title: string;
  let body: string;
  switch (intent.kind) {
    case "practice":
      title = intent.mode
        ? t("practiceMode", { mode: interview(`modes.${intent.mode}`) })
        : t("practice");
      body = intent.draft ? t("practiceDraft") : t("practiceBody");
      break;
    case "save":
      title = t("save");
      body = t("freeBody");
      break;
    case "track":
      title = t("track");
      body = t("freeBody");
      break;
  }
  return (
    <div
      className="rounded-pk-lg border border-pk-accent/40 bg-pk-accent-soft p-4 text-sm"
      data-sign-in-intent={intent.kind}
    >
      <p className="font-semibold text-pk-ink">{title}</p>
      <p className="mt-1 text-pk-ink-muted">{body}</p>
    </div>
  );
}

/**
 * What a free account adds, as a quiet row under the card so it never
 * competes with the form.
 */
async function Benefits({
  locale,
}: {
  locale: ReturnType<typeof parseLocale>;
}) {
  const t = await getTranslations({
    locale,
    namespace: "prepkit.account.signIn.benefits",
  });
  const items = [
    { key: "save", icon: Bookmark, label: t("save") },
    { key: "track", icon: Route, label: t("track") },
    { key: "practice", icon: MessagesSquare, label: t("practice") },
  ];
  return (
    <ul className="flex flex-col gap-3 px-2 text-sm text-pk-ink-muted sm:flex-row sm:justify-between sm:gap-4">
      {items.map(({ key, icon: Icon, label }) => (
        <li
          key={key}
          className="flex items-center gap-2 sm:flex-col sm:text-center"
        >
          <Icon aria-hidden className="size-4 shrink-0 text-pk-accent-text" />
          <span>{label}</span>
        </li>
      ))}
    </ul>
  );
}
