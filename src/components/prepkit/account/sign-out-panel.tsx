"use client";

import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import * as React from "react";

import { authClient } from "@/lib/auth-client";
import type { Locale } from "@/lib/i18n/config";
import {
  clearAnonymousState,
  clearSessionScopedState,
} from "@/lib/prepkit/anonymous-state";
import { clearGuideStorage } from "@/lib/prepkit/guide/launcher-storage";
import { PREPKIT_PATHS, authFlowHref } from "@/lib/prepkit/shell";

import { PkButton } from "../button";

/**
 * Explicit sign-out. Ends the server session, then clears every `prepkit.`
 * sessionStorage key (including a practice session's provider key) and the
 * anonymous drafts kept for the sign-in handoff (prompt 61), so a landing
 * answer does not stay behind on a shared device. On failure the member
 * stays signed in and can retry.
 */
export function SignOutPanel({ locale }: { locale: Locale }) {
  const t = useTranslations("prepkit.account.signOut");
  const router = useRouter();
  const [pending, setPending] = React.useState(false);
  const [failed, setFailed] = React.useState(false);

  const signOut = async () => {
    setPending(true);
    setFailed(false);
    try {
      const { error } = await authClient.signOut();
      if (error) {
        setFailed(true);
        return;
      }
      clearSessionScopedState();
      clearAnonymousState();
      // Prompt 71 P7.2: the guide's run, places and launcher copy go too.
      clearGuideStorage();
      router.replace(
        authFlowHref(locale, PREPKIT_PATHS.signOut, null, { done: "1" }),
      );
      router.refresh();
    } catch {
      setFailed(true);
    } finally {
      setPending(false);
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <PkButton
        type="button"
        size="lg"
        onClick={signOut}
        disabled={pending}
        aria-busy={pending}
      >
        {pending ? t("pending") : t("confirm")}
      </PkButton>
      {failed ? (
        <p role="alert" className="text-sm font-medium text-pk-danger">
          {t("failed")}
        </p>
      ) : null}
    </div>
  );
}
