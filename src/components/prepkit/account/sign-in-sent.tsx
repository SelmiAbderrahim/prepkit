"use client";

import { MailCheck } from "lucide-react";
import { useTranslations } from "next-intl";
import * as React from "react";

import type { Locale } from "@/lib/i18n/config";
import { RESEND_COOLDOWN_SECONDS } from "@/lib/prepkit/account-access";

import { PkButton, pkButtonVariants } from "../button";
import { RateLimitNotice } from "./rate-limit-notice";
import { requestMagicLink } from "./request-magic-link";
import { inboxLinks } from "./sent-panel";
import { useCountdown } from "./use-countdown";

/**
 * In-place "check your inbox" state for the sign-in card. Focus moves to
 * the heading so screen readers hear the change; resend waits out a short
 * cooldown, and a 429 switches to the server's wait.
 */
export function SignInSent({
  email,
  locale,
  next,
  onDifferentEmail,
}: {
  email: string;
  locale: Locale;
  next: string | null;
  onDifferentEmail: () => void;
}) {
  const t = useTranslations("prepkit.account.sent");
  const [pending, setPending] = React.useState(false);
  const [status, setStatus] = React.useState<"idle" | "resent" | "failed">(
    "idle",
  );
  const [limited, setLimited] = React.useState(false);
  const cooldown = useCountdown();
  const { start } = cooldown;
  const headingRef = React.useRef<HTMLHeadingElement>(null);

  React.useEffect(() => {
    headingRef.current?.focus();
    start(RESEND_COOLDOWN_SECONDS);
  }, [start]);

  const resend = async () => {
    setPending(true);
    setStatus("idle");
    setLimited(false);
    const outcome = await requestMagicLink(email, locale, next);
    setPending(false);
    if (outcome.kind === "limited") {
      setLimited(true);
      start(outcome.waitSeconds);
    } else if (outcome.kind === "sent") {
      setStatus("resent");
      start(RESEND_COOLDOWN_SECONDS);
    } else {
      setStatus("failed");
    }
  };

  const waiting = cooldown.remaining > 0;

  return (
    <div className="flex flex-col items-center gap-5 text-center">
      <span
        aria-hidden
        className="flex size-14 items-center justify-center rounded-full bg-pk-accent-soft text-pk-accent-text ring-1 ring-pk-accent/30"
      >
        <MailCheck className="size-7" />
      </span>
      <div className="flex flex-col gap-1.5">
        <h1
          ref={headingRef}
          tabIndex={-1}
          className="text-2xl font-semibold leading-tight tracking-tight text-pk-ink focus-visible:!outline-none"
        >
          {t("title")}
        </h1>
        <p className="text-[0.9375rem] text-pk-ink-muted">
          {t.rich("sentTo", {
            email: () => (
              <bdi dir="ltr" className="break-all font-semibold text-pk-ink">
                {email}
              </bdi>
            ),
          })}
        </p>
      </div>
      <ul className="flex w-full flex-wrap justify-center gap-2">
        {inboxLinks(email).map((inbox) => (
          <li key={inbox.id} className="min-w-0 flex-1">
            <a
              href={inbox.href}
              target="_blank"
              rel="noopener noreferrer"
              className={pkButtonVariants({
                variant: "secondary",
                width: "full",
              })}
            >
              {inbox.id === "gmail" ? t("openGmail") : t("openOutlook")}
            </a>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center justify-center gap-x-2 text-sm">
        <PkButton
          type="button"
          variant="ghost"
          onClick={resend}
          disabled={pending || waiting}
          aria-busy={pending}
          className="tabular-nums text-pk-accent-text"
        >
          {pending
            ? t("resending")
            : waiting && !limited
              ? t("resendIn", { seconds: cooldown.remaining })
              : t("resend")}
        </PkButton>
        <span aria-hidden className="text-pk-ink-muted">
          ·
        </span>
        <PkButton type="button" variant="ghost" onClick={onDifferentEmail}>
          {t("differentEmail")}
        </PkButton>
      </div>
      {limited ? (
        <div className="w-full text-start">
          <RateLimitNotice
            remaining={cooldown.remaining}
            waitSeconds={cooldown.total}
          />
        </div>
      ) : null}
      <div className="-mt-2 flex flex-col gap-2">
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
        <p className="text-xs text-pk-ink-muted">{t("linkOnce")}</p>
      </div>
    </div>
  );
}
