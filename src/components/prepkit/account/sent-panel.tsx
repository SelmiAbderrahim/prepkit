"use client";

import { useTranslations } from "next-intl";
import Link from "next/link";
import * as React from "react";

import { authClient } from "@/lib/auth-client";
import type { Locale } from "@/lib/i18n/config";
import {
  RESEND_COOLDOWN_SECONDS,
  retryAfterHeader,
  retryAfterSeconds,
  signInCallbacks,
} from "@/lib/prepkit/account-access";
import { readSignInEmail } from "@/lib/prepkit/anonymous-state";
import { PREPKIT_PATHS, authFlowHref } from "@/lib/prepkit/shell";

import { PkButton, pkButtonVariants } from "../button";
import { RateLimitNotice } from "./rate-limit-notice";
import { useCountdown } from "./use-countdown";

const INBOXES = [
  {
    id: "gmail",
    href: "https://mail.google.com/mail/u/0/#inbox",
    domains: ["gmail.com", "googlemail.com"],
  },
  {
    id: "outlook",
    href: "https://outlook.live.com/mail/0/inbox",
    domains: ["outlook.com", "hotmail.com", "live.com", "msn.com"],
  },
] as const;

/**
 * Webmail shortcuts: the matching inbox for a known consumer domain, both
 * for any other address (a work domain may use either), none without one.
 */
export function inboxLinks(email: string | null) {
  if (!email) return [];
  const domain = email.split("@").pop()?.toLowerCase() ?? "";
  const match = INBOXES.filter((inbox) =>
    (inbox.domains as readonly string[]).includes(domain),
  );
  return match.length > 0 ? match : [...INBOXES];
}

/**
 * "Check your email" plus resend. The address comes from this tab's
 * sessionStorage, never from the URL. Resend waits out a short cooldown
 * first; a 429 switches to the server's wait. Without a remembered address
 * the only action is to enter it again.
 */
export function SentPanel({
  locale,
  next,
}: {
  locale: Locale;
  next: string | null;
}) {
  const t = useTranslations("prepkit.account.sent");
  const [email, setEmail] = React.useState<string | null>(null);
  const [ready, setReady] = React.useState(false);
  const [pending, setPending] = React.useState(false);
  const [status, setStatus] = React.useState<"idle" | "resent" | "failed">(
    "idle",
  );
  const [limited, setLimited] = React.useState(false);
  const cooldown = useCountdown();
  const { start } = cooldown;

  React.useEffect(() => {
    setEmail(readSignInEmail());
    setReady(true);
    start(RESEND_COOLDOWN_SECONDS);
  }, [start]);

  const differentHref = authFlowHref(locale, PREPKIT_PATHS.signIn, next);

  const resend = async (resendEmail: string) => {
    setPending(true);
    setStatus("idle");
    setLimited(false);
    let retryAfter: string | null = null;
    try {
      const { error } = await authClient.signIn.magicLink({
        email: resendEmail,
        ...signInCallbacks(locale, next),
        fetchOptions: {
          onError: (context) => {
            retryAfter = retryAfterHeader(context.response.headers);
          },
        },
      });
      if (error?.status === 429) {
        setLimited(true);
        start(retryAfterSeconds(retryAfter));
      } else if (error) {
        setStatus("failed");
      } else {
        setStatus("resent");
        start(RESEND_COOLDOWN_SECONDS);
      }
    } catch {
      setStatus("failed");
    } finally {
      setPending(false);
    }
  };

  if (!ready) {
    return <p className="text-sm text-pk-ink-muted">{t("checking")}</p>;
  }

  return (
    <div className="flex flex-col gap-4">
      {email ? (
        <p className="text-sm text-pk-ink">
          {t.rich("sentTo", {
            email: () => (
              <strong dir="ltr" className="break-all font-semibold">
                {email}
              </strong>
            ),
          })}
        </p>
      ) : (
        <p className="text-sm text-pk-ink">{t("noEmail")}</p>
      )}
      {inboxLinks(email).length > 0 ? (
        <ul className="flex flex-wrap gap-2">
          {inboxLinks(email).map((inbox) => (
            <li key={inbox.id}>
              <a
                href={inbox.href}
                target="_blank"
                rel="noopener noreferrer"
                className={pkButtonVariants({ variant: "secondary" })}
              >
                {inbox.id === "gmail" ? t("openGmail") : t("openOutlook")}
              </a>
            </li>
          ))}
        </ul>
      ) : null}
      <ul className="list-disc space-y-1 ps-5 text-sm text-pk-ink-muted">
        <li>{t("tipExpiry")}</li>
        <li>{t("tipSpam")}</li>
        <li>{t("tipSameDevice")}</li>
      </ul>
      <div className="flex flex-col gap-3 sm:flex-row">
        {email ? (
          <PkButton
            type="button"
            onClick={() => resend(email)}
            disabled={pending || cooldown.remaining > 0}
            aria-busy={pending}
          >
            {pending
              ? t("resending")
              : cooldown.remaining > 0 && !limited
                ? t("resendIn", { seconds: cooldown.remaining })
                : t("resend")}
          </PkButton>
        ) : null}
        <Link
          href={differentHref}
          className={pkButtonVariants({
            variant: email ? "secondary" : "primary",
          })}
        >
          {email ? t("differentEmail") : t("enterEmail")}
        </Link>
      </div>
      {limited ? (
        <RateLimitNotice
          remaining={cooldown.remaining}
          waitSeconds={cooldown.total}
        />
      ) : null}
      <div aria-live="polite" className="text-sm">
        {status === "resent" ? (
          <p className="font-medium text-pk-success">{t("resent")}</p>
        ) : null}
      </div>
      {status === "failed" ? (
        <p role="alert" className="text-sm font-medium text-pk-danger">
          {t("resendFailed")}
        </p>
      ) : null}
    </div>
  );
}
