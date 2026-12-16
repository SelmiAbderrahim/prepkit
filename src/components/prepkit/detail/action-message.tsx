"use client";

import { useTranslations } from "next-intl";

import type { ActionErrorKind } from "@/lib/prepkit/member-action-errors";
import { cn } from "@/lib/utils";

export type ActionNotice =
  | { tone: "ok"; text: string }
  | { tone: "error"; kind: ActionErrorKind; text: string };

/**
 * Live status line for a member action. Errors name what happened and offer
 * one safe next step: retry, sign in again, or nothing while offline or
 * rate limited (the text says when to try again).
 */
export function ActionMessage({
  notice,
  onRetry,
  signInHref,
  className,
}: {
  notice: ActionNotice | null;
  onRetry?: () => void;
  signInHref?: string;
  className?: string;
}) {
  const t = useTranslations("prepkit.detail.actions.states");
  return (
    <p
      role="status"
      aria-live="polite"
      className={cn(
        "min-h-5 text-sm",
        notice?.tone === "error" ? "text-pk-danger" : "text-pk-ink-muted",
        className,
      )}
    >
      {notice ? (
        <>
          {notice.text}
          {notice.tone === "error" && notice.kind === "signIn" && signInHref ? (
            <>
              {" "}
              <a
                href={signInHref}
                className="inline-flex min-h-11 min-w-11 items-center font-medium text-pk-accent-text underline underline-offset-4"
              >
                {t("signInAction")}
              </a>
            </>
          ) : null}
          {notice.tone === "error" &&
          (notice.kind === "retry" || notice.kind === "conflict") &&
          onRetry ? (
            <>
              {" "}
              <button
                type="button"
                onClick={onRetry}
                className="inline-flex min-h-11 min-w-11 items-center font-medium text-pk-accent-text underline underline-offset-4"
              >
                {t("retry")}
              </button>
            </>
          ) : null}
        </>
      ) : null}
    </p>
  );
}

/** Localized text for a classified failure, with a fallback line. */
export function useStateText() {
  const t = useTranslations("prepkit.detail.actions.states");
  return (kind: ActionErrorKind, fallback: string) =>
    kind === "offline"
      ? t("offline")
      : kind === "rateLimit"
        ? t("rateLimit")
        : kind === "gone"
          ? t("gone")
          : kind === "signIn"
            ? t("signIn")
            : fallback;
}
