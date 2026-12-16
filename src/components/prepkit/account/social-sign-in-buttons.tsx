"use client";

import { Github } from "lucide-react";
import { useState } from "react";

import { authClient } from "@/lib/auth-client";
import type { Locale } from "@/lib/i18n/config";
import { signInCallbacks } from "@/lib/prepkit/account-access";
import type { SocialProvider } from "@/lib/prepkit/social-providers";

import { PkButton } from "../button";

function GoogleMark() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path
        fill="#4285F4"
        d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.4h6.5a5.6 5.6 0 0 1-2.4 3.6v3h3.9c2.3-2.1 3.5-5.2 3.5-8.7Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.2 0 6-1.1 8-2.9l-3.9-3c-1.1.7-2.5 1.2-4.1 1.2-3.1 0-5.8-2.1-6.7-5H1.3v3.1A12 12 0 0 0 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.3 14.3a7.2 7.2 0 0 1 0-4.6V6.6h-4a12 12 0 0 0 0 10.8l4-3.1Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.8c1.8 0 3.3.6 4.6 1.8l3.4-3.4A12 12 0 0 0 1.3 6.6l4 3.1c.9-2.9 3.6-4.9 6.7-4.9Z"
      />
    </svg>
  );
}

export type SocialSignInConfig = {
  providers: SocialProvider[];
  labels: Record<SocialProvider, string> & { failed: string; orEmail: string };
};

/**
 * "Continue with GitHub / Google". better-auth starts the OAuth flow and
 * redirects to the provider; on return the same completion route as the
 * magic link resolves the role and the validated `next` destination, so a
 * practice intent survives either way. Only configured providers
 * are passed in by the server.
 */
export function SocialSignInButtons({
  locale,
  providers,
  next,
  labels,
}: {
  locale: Locale;
  providers: readonly SocialProvider[];
  next: string | null;
  labels: SocialSignInConfig["labels"];
}) {
  const [pending, setPending] = useState<SocialProvider | null>(null);
  const [failed, setFailed] = useState(false);

  const start = async (provider: SocialProvider) => {
    setPending(provider);
    setFailed(false);
    try {
      const { error } = await authClient.signIn.social({
        provider,
        ...signInCallbacks(locale, next),
      });
      if (error) {
        setFailed(true);
        setPending(null);
      }
      // On success the browser is already navigating to the provider.
    } catch {
      setFailed(true);
      setPending(null);
    }
  };

  return (
    <div className="flex flex-col gap-2.5">
      {providers.map((provider) => (
        <PkButton
          key={provider}
          type="button"
          variant="secondary"
          size="lg"
          width="full"
          disabled={pending !== null}
          aria-busy={pending === provider}
          onClick={() => start(provider)}
          data-provider={provider}
        >
          {provider === "github" ? <Github aria-hidden /> : <GoogleMark />}
          {labels[provider]}
        </PkButton>
      ))}
      {failed ? (
        <p role="alert" className="text-sm font-medium text-pk-danger">
          {labels.failed}
        </p>
      ) : null}
    </div>
  );
}

/** Buttons plus the "or continue with email" divider above a magic-link form. */
export function SocialSignInSection({
  locale,
  config,
  next,
  divider = true,
}: {
  locale: Locale;
  config: SocialSignInConfig;
  next: string | null;
  divider?: boolean;
}) {
  return (
    <div className="flex flex-col gap-4" data-social-sign-in>
      <SocialSignInButtons
        locale={locale}
        providers={config.providers}
        next={next}
        labels={config.labels}
      />
      {divider ? (
        <p className="flex items-center gap-3 text-xs text-pk-ink-muted">
          <span aria-hidden className="h-px flex-1 bg-pk-line" />
          {config.labels.orEmail}
          <span aria-hidden className="h-px flex-1 bg-pk-line" />
        </p>
      ) : null}
    </div>
  );
}
