"use client";

import { useTranslations } from "next-intl";
import Link from "next/link";
import { type FormEvent, useCallback, useEffect, useId, useState } from "react";

import { PkButton } from "@/components/prepkit/button";
import { StatePanel } from "@/components/prepkit/state-panel";
import { type Locale, prefixLocale } from "@/lib/i18n/config";
import {
  NEWSLETTER_FREQUENCIES,
  type NewsletterFrequency,
  type NewsletterStatus,
} from "@/lib/prepkit/growth";
import { memberApi, memberErrorCode } from "@/lib/prepkit/member-client";

import { useFragmentToken } from "./use-fragment-token";

type State = {
  status: NewsletterStatus;
  frequency: NewsletterFrequency;
  maskedEmail: string | null;
};
type Problem = "failed" | "offline" | "rateLimited";

function problemFor(error: unknown): Problem | "invalid" {
  const code = memberErrorCode(error);
  if (code === "NOT_FOUND") return "invalid";
  if (code === "TOO_MANY_REQUESTS") return "rateLimited";
  return code === null ? "offline" : "failed";
}

/**
 * Newsletter preferences behind the signed manage link: frequency and
 * unsubscribe. `autoUnsubscribe` is the email footer's one-click path; it
 * runs once after hydration (mail scanners do not execute scripts) and
 * keeps a manual button when that request fails.
 */
export function NewsletterPreferences({
  locale,
  autoUnsubscribe = false,
}: {
  locale: Locale;
  autoUnsubscribe?: boolean;
}) {
  const t = useTranslations("prepkit.growth.preferences");
  const tUnsub = useTranslations("prepkit.growth.unsubscribe");
  const token = useFragmentToken();
  const id = useId();
  const [state, setState] = useState<State | null>(null);
  const [loadProblem, setLoadProblem] = useState<Problem | "invalid" | null>(
    null,
  );
  const [frequency, setFrequency] = useState<NewsletterFrequency>("weekly");
  const [busy, setBusy] = useState<"save" | "unsubscribe" | null>(null);
  const [notice, setNotice] = useState<"saved" | Problem | null>(null);
  const [autoTried, setAutoTried] = useState(false);
  const signup = prefixLocale("/newsletter", locale);

  const load = useCallback(async (value: string) => {
    setLoadProblem(null);
    try {
      const result = await memberApi().growth.manage.query({ token: value });
      setState(result);
      setFrequency(result.frequency);
    } catch (error) {
      setLoadProblem(problemFor(error));
    }
  }, []);

  const unsubscribe = useCallback(
    async (value: string) => {
      setBusy("unsubscribe");
      setNotice(null);
      try {
        await memberApi().growth.unsubscribe.mutate({ token: value });
        setState((current) =>
          current
            ? { ...current, status: "unsubscribed", maskedEmail: null }
            : { status: "unsubscribed", frequency, maskedEmail: null },
        );
      } catch (error) {
        const problem = problemFor(error);
        if (problem === "invalid") setLoadProblem("invalid");
        else setNotice(problem);
      } finally {
        setBusy(null);
      }
    },
    [frequency],
  );

  useEffect(() => {
    if (!token) return;
    if (autoUnsubscribe) {
      if (autoTried) return;
      setAutoTried(true);
      void unsubscribe(token);
      return;
    }
    void load(token);
  }, [token, autoUnsubscribe, autoTried, load, unsubscribe]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token || busy) return;
    setBusy("save");
    setNotice(null);
    try {
      const result = await memberApi().growth.updatePreferences.mutate({
        token,
        frequency,
      });
      setState(result);
      setNotice("saved");
    } catch (error) {
      const problem = problemFor(error);
      if (problem === "invalid") setLoadProblem("invalid");
      else setNotice(problem);
    } finally {
      setBusy(null);
    }
  }

  if (token === undefined) {
    return (
      <p role="status" className="text-sm text-pk-ink-muted">
        {t("loading")}
      </p>
    );
  }
  if (token === null || loadProblem === "invalid") {
    return (
      <StatePanel
        kind="notFound"
        title={t("invalidTitle")}
        body={t("invalidBody")}
        primaryAction={
          <PkButton asChild variant="secondary">
            <Link href={signup}>{t("resubscribe")}</Link>
          </PkButton>
        }
      />
    );
  }
  if (state?.status === "unsubscribed") {
    return (
      <section aria-labelledby={`${id}-done`} className="space-y-3">
        <h2 id={`${id}-done`} className="text-lg font-semibold text-pk-ink">
          {t("unsubscribedTitle")}
        </h2>
        <p role="status" className="text-pk-ink-muted">
          {t("unsubscribedBody")}
        </p>
        <PkButton asChild variant="secondary">
          <Link href={signup}>{t("resubscribe")}</Link>
        </PkButton>
      </section>
    );
  }
  if (autoUnsubscribe) {
    return (
      <div className="space-y-4">
        <p className="text-pk-ink">
          {busy === "unsubscribe" ? tUnsub("working") : tUnsub("manual")}
        </p>
        {notice && notice !== "saved" ? (
          <p role="alert" className="text-sm font-medium text-pk-danger">
            {t(notice)}
          </p>
        ) : null}
        <PkButton
          type="button"
          variant="danger"
          onClick={() => void unsubscribe(token)}
          disabled={busy === "unsubscribe"}
        >
          {busy === "unsubscribe" ? t("unsubscribing") : tUnsub("button")}
        </PkButton>
      </div>
    );
  }
  if (loadProblem) {
    return (
      <StatePanel
        kind={loadProblem === "offline" ? "offline" : "error"}
        title={t(loadProblem)}
        live
        primaryAction={
          <PkButton type="button" onClick={() => void load(token)}>
            {t("retry")}
          </PkButton>
        }
      />
    );
  }
  if (!state) {
    return (
      <p role="status" className="text-sm text-pk-ink-muted">
        {t("loading")}
      </p>
    );
  }

  return (
    <div className="space-y-6">
      {state.maskedEmail ? (
        <p className="text-pk-ink">
          {t("address", { email: `\u2068${state.maskedEmail}\u2069` })}
        </p>
      ) : null}
      <p className="text-sm text-pk-ink-muted">
        {state.status === "pending" ? t("statusPending") : t("statusConfirmed")}
      </p>
      <form onSubmit={save} className="space-y-4" aria-busy={busy === "save"}>
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium text-pk-ink">
            {t("frequencyLegend")}
          </legend>
          {NEWSLETTER_FREQUENCIES.map((value) => (
            <div key={value} className="flex min-h-11 items-center gap-3">
              <input
                id={`${id}-${value}`}
                type="radio"
                name="frequency"
                value={value}
                checked={frequency === value}
                onChange={() => setFrequency(value)}
                className="size-5 accent-pk-accent"
              />
              <label
                htmlFor={`${id}-${value}`}
                className="-my-3 block cursor-pointer py-3 text-sm text-pk-ink"
              >
                {t(value)}
              </label>
            </div>
          ))}
        </fieldset>
        {notice ? (
          <p
            role={notice === "saved" ? "status" : "alert"}
            className={
              notice === "saved"
                ? "text-sm text-pk-success"
                : "text-sm font-medium text-pk-danger"
            }
          >
            {t(notice)}
          </p>
        ) : null}
        <div className="flex flex-wrap gap-3">
          <PkButton type="submit" disabled={busy !== null}>
            {busy === "save" ? t("saving") : t("save")}
          </PkButton>
          <PkButton
            type="button"
            variant="secondary"
            onClick={() => void unsubscribe(token)}
            disabled={busy !== null}
          >
            {busy === "unsubscribe" ? t("unsubscribing") : t("unsubscribe")}
          </PkButton>
        </div>
      </form>
    </div>
  );
}
