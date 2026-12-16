"use client";

import Link from "next/link";
import {
  type FormEvent,
  type ReactNode,
  useEffect,
  useId,
  useState,
} from "react";

import { PkButton } from "@/components/prepkit/button";
import { pkControlClass } from "@/components/prepkit/field";
import type { Locale } from "@/lib/i18n/config";
import type { NewsletterSurface } from "@/lib/prepkit/growth";
import { typedBeforeHydration } from "@/lib/prepkit/typed-before-hydration";

type Phase = "idle" | "sending" | "sent";
type Problem =
  | "emailRequired"
  | "invalidEmail"
  | "consentRequired"
  | "rateLimited"
  | "offline"
  | "failed";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Newsletter capture (prompt 41): one email field and an explicit consent
 * checkbox that starts unticked. The server always answers "check your
 * inbox", so the form never reveals whether an address is subscribed.
 * Input survives validation errors, rate limits, and offline retries.
 */
export type NewsletterSignupLabels = Record<
  | "title"
  | "intro"
  | "optional"
  | "emailRequired"
  | "emailLabel"
  | "consent"
  | "privacyLink"
  | "submit"
  | "submitting"
  | "retry"
  | "successTitle"
  | "successBody"
  | "invalidEmail"
  | "consentRequired"
  | "rateLimited"
  | "offline"
  | "failed",
  string
>;

export function NewsletterSignup({
  locale,
  surface,
  privacyHref,
  labels,
  compact = false,
  layout = "card",
  legalLinks,
}: {
  locale: Locale;
  surface: NewsletterSurface;
  privacyHref: string;
  labels: NewsletterSignupLabels;
  compact?: boolean;
  /** "inline" is the footer's one-row field and button, without a card. */
  layout?: "card" | "inline";
  legalLinks?: ReactNode;
}) {
  const inline = layout === "inline";
  const frame = inline
    ? "text-sm"
    : "rounded-pk border border-pk-line bg-pk-surface p-4 sm:p-6";
  const headingClass = inline
    ? "text-sm font-semibold text-pk-ink"
    : "text-lg font-semibold text-pk-ink";
  const t = (key: keyof NewsletterSignupLabels) => labels[key];
  const id = useId();
  const [email, setEmail] = useState("");
  const [consent, setConsent] = useState(false);
  const [phase, setPhase] = useState<Phase>("idle");
  const [problem, setProblem] = useState<Problem | null>(null);
  // Move focus to the first invalid field so an empty or rejected submit is
  // never silent, for pointer and screen-reader users alike.
  const focusField = (field: "email" | "consent") =>
    document.getElementById(`${id}-${field}`)?.focus();
  useEffect(() => {
    // Autofill or fast typing can beat hydration; keep that address.
    const typed = typedBeforeHydration(`${id}-email`);
    if (typed) setEmail(typed);
  }, [id]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (phase === "sending") return;
    const value = email.trim();
    if (!value) {
      setProblem("emailRequired");
      return focusField("email");
    }
    if (!EMAIL.test(value)) {
      setProblem("invalidEmail");
      return focusField("email");
    }
    if (!consent) {
      setProblem("consentRequired");
      return focusField("consent");
    }
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      return setProblem("offline");
    }
    setProblem(null);
    setPhase("sending");
    // The API client is fetched on submit, so a footer form on every page
    // does not add the tRPC client to the initial bundle.
    let client: typeof import("@/lib/prepkit/member-client") | null = null;
    try {
      client = await import("@/lib/prepkit/member-client");
      await client.memberApi().growth.subscribe.mutate({
        email: value,
        locale,
        surface,
        consent: true,
      });
      setPhase("sent");
    } catch (error) {
      const code = client ? client.memberErrorCode(error) : null;
      setProblem(
        code === "TOO_MANY_REQUESTS"
          ? "rateLimited"
          : code === "BAD_REQUEST"
            ? "invalidEmail"
            : code === null
              ? "offline"
              : "failed",
      );
      setPhase("idle");
    }
  }

  const headingId = `${id}-heading`;
  if (phase === "sent") {
    return (
      <section aria-labelledby={headingId} className={frame}>
        <h2 id={headingId} className={headingClass}>
          {t("successTitle")}
        </h2>
        <p role="status" className="mt-2 text-sm text-pk-ink-muted">
          {t("successBody")}
        </p>
        {legalLinks}
      </section>
    );
  }

  const fieldError =
    problem === "invalidEmail" || problem === "emailRequired"
      ? t(problem)
      : null;
  const consentError =
    problem === "consentRequired" ? t("consentRequired") : null;
  const formError =
    problem === "rateLimited" || problem === "offline" || problem === "failed"
      ? t(problem)
      : null;

  return (
    <section aria-labelledby={headingId} className={frame}>
      <h2 id={headingId} className={headingClass}>
        {t("title")}
      </h2>
      {compact ? null : (
        <p className="mt-1 text-sm text-pk-ink-muted">{t("intro")}</p>
      )}
      <p className="mt-1 text-xs text-pk-ink-muted">{t("optional")}</p>
      <form
        noValidate
        onSubmit={submit}
        className="mt-4 flex flex-col gap-3"
        aria-busy={phase === "sending"}
      >
        <div className="flex flex-col gap-1.5">
          <label
            htmlFor={`${id}-email`}
            className={inline ? "sr-only" : "text-sm font-medium text-pk-ink"}
          >
            {t("emailLabel")}
          </label>
          <div
            className={inline ? "flex flex-col gap-2 sm:flex-row" : "contents"}
          >
            <input
              id={`${id}-email`}
              type="email"
              name="email"
              autoComplete="email"
              inputMode="email"
              dir="ltr"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              aria-invalid={fieldError ? true : undefined}
              aria-describedby={fieldError ? `${id}-email-error` : undefined}
              placeholder={inline ? t("emailLabel") : undefined}
              className={pkControlClass}
            />
            {inline ? (
              <PkButton
                type="submit"
                className="shrink-0"
                disabled={phase === "sending"}
              >
                {phase === "sending" ? t("submitting") : t("submit")}
              </PkButton>
            ) : null}
          </div>
          {fieldError ? (
            <p
              id={`${id}-email-error`}
              role="alert"
              className="text-sm font-medium text-pk-danger"
            >
              {fieldError}
            </p>
          ) : null}
        </div>
        <div className="flex items-start gap-3">
          <input
            id={`${id}-consent`}
            type="checkbox"
            checked={consent}
            onChange={(event) => setConsent(event.target.checked)}
            aria-invalid={consentError ? true : undefined}
            aria-describedby={consentError ? `${id}-consent-error` : undefined}
            className="mt-0.5 size-5 shrink-0 accent-pk-accent"
          />
          <div className="flex flex-col gap-1">
            <label
              htmlFor={`${id}-consent`}
              className="-my-3 block cursor-pointer py-3 text-sm text-pk-ink"
            >
              {t("consent")}
            </label>
            <Link
              href={privacyHref}
              className="-my-3 inline-flex min-h-11 items-center self-start text-sm text-pk-accent-text underline underline-offset-4"
            >
              {t("privacyLink")}
            </Link>
            {consentError ? (
              <p
                id={`${id}-consent-error`}
                role="alert"
                className="text-sm font-medium text-pk-danger"
              >
                {consentError}
              </p>
            ) : null}
          </div>
        </div>
        {formError ? (
          <p role="alert" className="text-sm font-medium text-pk-danger">
            {formError}
          </p>
        ) : null}
        {inline ? null : (
          <div>
            <PkButton type="submit" disabled={phase === "sending"}>
              {phase === "sending"
                ? t("submitting")
                : formError
                  ? t("retry")
                  : t("submit")}
            </PkButton>
          </div>
        )}
      </form>
      {inline ? null : legalLinks}
    </section>
  );
}
