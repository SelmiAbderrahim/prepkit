import { authClient } from "@/lib/auth-client";
import type { Locale } from "@/lib/i18n/config";
import {
  retryAfterHeader,
  retryAfterSeconds,
  signInCallbacks,
} from "@/lib/prepkit/account-access";

export type MagicLinkOutcome =
  | { kind: "sent" }
  | { kind: "limited"; waitSeconds: number }
  | { kind: "failed" }
  | { kind: "offline" };

/**
 * One magic-link request, shared by the form and every resend. better-auth
 * answers the same way whether or not an account exists, so "sent" reveals
 * nothing about registration. A 429 carries the server's wait.
 */
export async function requestMagicLink(
  email: string,
  locale: Locale,
  next: string | null,
): Promise<MagicLinkOutcome> {
  let retryAfter: string | null = null;
  try {
    const { error } = await authClient.signIn.magicLink({
      email,
      ...signInCallbacks(locale, next),
      fetchOptions: {
        onError: (context) => {
          retryAfter = retryAfterHeader(context.response.headers);
        },
      },
    });
    if (error?.status === 429) {
      return { kind: "limited", waitSeconds: retryAfterSeconds(retryAfter) };
    }
    return error ? { kind: "failed" } : { kind: "sent" };
  } catch {
    return { kind: navigator.onLine === false ? "offline" : "failed" };
  }
}
