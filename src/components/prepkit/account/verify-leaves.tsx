"use client";

import { useTranslations } from "next-intl";
import * as React from "react";

import { tokenFingerprint } from "@/lib/prepkit/account-access";
import {
  markLinkConsumed,
  wasLinkConsumed,
} from "@/lib/prepkit/anonymous-state";

import { pkButtonVariants } from "../button";

/**
 * "Continue signing in". A plain link to the consuming endpoint, so it works
 * without JavaScript; when scripts run it also records a local, one-way
 * marker so a later visit to the same link can say "already used".
 *
 * With `auto` it follows itself once, as soon as the tab is visible, so a
 * prerendered or background tab does not spend the single-use token.
 */
export function ContinueSignInLink({
  href,
  token,
  label,
  pendingLabel,
  auto = false,
}: {
  href: string;
  token: string;
  label: string;
  pendingLabel: string;
  auto?: boolean;
}) {
  const [pending, setPending] = React.useState(false);
  const link = React.useRef<HTMLAnchorElement>(null);
  const followed = React.useRef(false);
  React.useEffect(() => {
    if (!auto) return;
    const follow = () => {
      if (followed.current || document.visibilityState !== "visible") return;
      followed.current = true;
      link.current?.click();
    };
    follow();
    document.addEventListener("visibilitychange", follow);
    return () => document.removeEventListener("visibilitychange", follow);
  }, [auto]);
  return (
    <a
      ref={link}
      href={href}
      rel="nofollow noreferrer"
      onClick={() => {
        followed.current = true;
        markLinkConsumed(tokenFingerprint(token));
        setPending(true);
      }}
      aria-disabled={pending || undefined}
      className={pkButtonVariants({ size: "lg", width: "full" })}
    >
      {pending ? pendingLabel : label}
    </a>
  );
}

/**
 * The server cannot tell "already used" from "never valid" once a token is
 * gone. If this browser opened the link before, say so.
 */
export function UsedLinkHint({ token }: { token: string | null }) {
  const t = useTranslations("prepkit.account.verify");
  const [used, setUsed] = React.useState(false);
  React.useEffect(() => {
    if (token) setUsed(wasLinkConsumed(tokenFingerprint(token)));
  }, [token]);
  return used ? (
    <p className="text-sm font-medium text-pk-ink">{t("usedHere")}</p>
  ) : null;
}
