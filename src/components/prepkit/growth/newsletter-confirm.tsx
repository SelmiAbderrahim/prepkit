"use client";

import { useTranslations } from "next-intl";
import Link from "next/link";
import { useRef, useState } from "react";

import { PkButton } from "@/components/prepkit/button";
import { StatePanel } from "@/components/prepkit/state-panel";
import { type Locale, prefixLocale } from "@/lib/i18n/config";
import { memberApi, memberErrorCode } from "@/lib/prepkit/member-client";

import { runExclusive } from "./exclusive-action";
import { useFragmentToken } from "./use-fragment-token";

type Phase = "ready" | "confirming" | "done" | "invalid" | "failed" | "offline";

/**
 * Double opt-in confirmation. The page never confirms on load, because mail
 * scanners open links; a person presses one button. Retrying a confirmed
 * link is harmless and shows the same success state.
 */
export function NewsletterConfirm({ locale }: { locale: Locale }) {
  const t = useTranslations("prepkit.growth.confirm");
  const token = useFragmentToken();
  const [phase, setPhase] = useState<Phase>("ready");
  const [manageToken, setManageToken] = useState<string | null>(null);
  const confirming = useRef(false);
  const signup = prefixLocale("/newsletter", locale);

  async function confirm() {
    await runExclusive(confirming, async () => {
      setPhase("confirming");
      try {
        const result = await memberApi().growth.confirm.mutate({
          token: token as string,
        });
        setManageToken(result.manageToken);
        setPhase("done");
      } catch (error) {
        const code = memberErrorCode(error);
        setPhase(
          code === "NOT_FOUND"
            ? "invalid"
            : code === null
              ? "offline"
              : "failed",
        );
      }
    });
  }

  if (token === undefined) {
    return (
      <p role="status" className="text-sm text-pk-ink-muted">
        {t("confirming")}
      </p>
    );
  }
  if (token === null) {
    return (
      <StatePanel
        kind="notFound"
        title={t("invalidTitle")}
        body={t("missingToken")}
        primaryAction={
          <PkButton asChild variant="secondary">
            <Link href={signup}>{t("signupAgain")}</Link>
          </PkButton>
        }
      />
    );
  }
  if (phase === "invalid") {
    return (
      <StatePanel
        kind="expired"
        title={t("invalidTitle")}
        body={t("invalidBody")}
        primaryAction={
          <PkButton asChild>
            <Link href={signup}>{t("signupAgain")}</Link>
          </PkButton>
        }
        live
      />
    );
  }
  if (phase === "done") {
    return (
      <section aria-labelledby="newsletter-confirmed" className="space-y-3">
        <h2
          id="newsletter-confirmed"
          className="text-lg font-semibold text-pk-ink"
        >
          {t("successTitle")}
        </h2>
        <p role="status" className="text-pk-ink-muted">
          {t("successBody")}
        </p>
        <div className="flex flex-wrap gap-3">
          <PkButton asChild>
            <Link href={prefixLocale("/browse", locale)}>{t("browse")}</Link>
          </PkButton>
          {manageToken ? (
            <PkButton asChild variant="secondary">
              <a
                href={`${prefixLocale("/newsletter/preferences", locale)}#token=${encodeURIComponent(manageToken)}`}
              >
                {t("manage")}
              </a>
            </PkButton>
          ) : null}
        </div>
      </section>
    );
  }
  return (
    <div className="space-y-4">
      <p className="text-pk-ink">{t("intro")}</p>
      {phase === "failed" || phase === "offline" ? (
        <p role="alert" className="text-sm font-medium text-pk-danger">
          {t(phase)}
        </p>
      ) : null}
      <PkButton
        type="button"
        onClick={confirm}
        disabled={phase === "confirming"}
        aria-busy={phase === "confirming"}
      >
        {phase === "confirming"
          ? t("confirming")
          : phase === "failed" || phase === "offline"
            ? t("retry")
            : t("button")}
      </PkButton>
    </div>
  );
}
