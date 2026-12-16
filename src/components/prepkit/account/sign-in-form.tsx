"use client";

import { AlertCircle, Loader2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import * as React from "react";

import type { Locale } from "@/lib/i18n/config";
import { looksLikeEmail } from "@/lib/prepkit/account-access";
import { rememberSignInEmail } from "@/lib/prepkit/anonymous-state";
import { PREPKIT_PATHS, authFlowHref } from "@/lib/prepkit/shell";
import { typedBeforeHydration } from "@/lib/prepkit/typed-before-hydration";

import { pkControlClass } from "@/components/prepkit/field";
import { cn } from "@/lib/utils";
import { PkButton } from "../button";
import { RateLimitNotice } from "./rate-limit-notice";
import { requestMagicLink } from "./request-magic-link";
import { useCountdown } from "./use-countdown";

/**
 * Magic-link request. The form always moves on to the same "sent" state,
 * so it never reveals whether an email is registered. With `onSent` the
 * caller swaps in that state in place; without it the form navigates to the
 * sent page. A 429 shows the wait from `Retry-After`; other failures keep
 * the typed email for an easy retry.
 */
export function SignInForm({
  locale,
  next,
  onSent,
  autoFocus = false,
}: {
  locale: Locale;
  next: string | null;
  /** Show the sent state in place instead of navigating. */
  onSent?: (email: string) => void;
  autoFocus?: boolean;
}) {
  const t = useTranslations("prepkit.account.signIn");
  const router = useRouter();
  const [email, setEmail] = React.useState("");
  const [pending, setPending] = React.useState(false);
  const [invalid, setInvalid] = React.useState(false);
  const [error, setError] = React.useState<"failed" | "offline" | null>(null);
  const countdown = useCountdown();
  // The request needs JavaScript; keep the button inert until hydration so a
  // native submit can never put the address in a URL.
  const [ready, setReady] = React.useState(false);
  React.useEffect(() => {
    // Autofill or fast typing can beat hydration; keep that address.
    const typed = typedBeforeHydration("pk-sign-in-email");
    if (typed) setEmail(typed);
    setReady(true);
  }, []);
  const inputRef = React.useRef<HTMLInputElement>(null);
  const errorId = React.useId();

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pending || countdown.remaining > 0) return;
    const value = email.trim();
    if (!looksLikeEmail(value)) {
      setInvalid(true);
      inputRef.current?.focus();
      return;
    }
    setInvalid(false);
    setError(null);
    setPending(true);
    const outcome = await requestMagicLink(value, locale, next);
    setPending(false);
    if (outcome.kind === "limited") {
      countdown.start(outcome.waitSeconds);
      return;
    }
    if (outcome.kind !== "sent") {
      setError(outcome.kind);
      return;
    }
    rememberSignInEmail(value);
    if (onSent) onSent(value);
    else router.push(authFlowHref(locale, PREPKIT_PATHS.signInSent, next));
  };

  const limited = countdown.remaining > 0;

  return (
    <form
      method="post"
      onSubmit={submit}
      noValidate
      className="flex flex-col gap-3"
    >
      <div className="flex flex-col gap-1.5">
        <label
          htmlFor="pk-sign-in-email"
          className="text-sm font-medium text-pk-ink"
        >
          {t("emailLabel")}
        </label>
        <input
          ref={inputRef}
          id="pk-sign-in-email"
          name="email"
          type="email"
          inputMode="email"
          autoComplete="email"
          autoCapitalize="none"
          // biome-ignore lint/a11y/noAutofocus: the field is the page's only task.
          autoFocus={autoFocus}
          spellCheck={false}
          required
          dir="ltr"
          placeholder={t("emailPlaceholder")}
          value={email}
          onChange={(event) => {
            setEmail(event.target.value);
            if (invalid) setInvalid(false);
          }}
          onBlur={() => {
            // Judge only a finished address; tabbing past an empty field is fine.
            const value = email.trim();
            if (value && !looksLikeEmail(value)) setInvalid(true);
          }}
          aria-invalid={invalid ? true : undefined}
          aria-describedby={invalid ? errorId : undefined}
          className={cn(pkControlClass, "min-h-12 px-3.5")}
        />
        {invalid ? (
          <p
            id={errorId}
            role="alert"
            className="text-sm font-medium text-pk-danger"
          >
            {t("invalidEmail")}
          </p>
        ) : null}
      </div>
      <PkButton
        type="submit"
        width="full"
        size="xl"
        disabled={!ready || pending || limited}
        aria-busy={pending}
        // Inert only until hydration, which is near-instant: keep the full
        // primary color so the main action never reads as unavailable.
        className={
          ready ? "font-semibold" : "font-semibold disabled:opacity-100"
        }
      >
        {pending ? (
          <>
            <Loader2
              aria-hidden
              className="animate-spin motion-reduce:animate-none"
            />
            {t("pending")}
          </>
        ) : (
          t("submit")
        )}
      </PkButton>
      <RateLimitNotice
        remaining={countdown.remaining}
        waitSeconds={countdown.total}
      />
      {error ? (
        <p
          role="alert"
          className="flex items-start gap-2 rounded-pk border border-pk-danger/30 bg-pk-danger/10 px-3 py-2 text-sm text-pk-ink"
        >
          <AlertCircle
            aria-hidden
            className="mt-0.5 size-4 shrink-0 text-pk-danger"
          />
          {error === "offline" ? t("offline") : t("failed")}
        </p>
      ) : null}
    </form>
  );
}
