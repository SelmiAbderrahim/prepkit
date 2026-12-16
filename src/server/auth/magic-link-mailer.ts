import "server-only";

import { type Locale, defaultLocale } from "@/lib/i18n/config";
import { sendEmail } from "@/server/email";
import { maskEmail, urlOrigin } from "@/server/email/redact";

/**
 * Magic-link delivery seam.
 *
 * Passwordless sign-in funnels through this module. It delegates to
 * `@/server/email`, which either talks to Resend (when an API key is
 * configured) or records into an in-memory outbox (dev and tests). The small
 * outbox here keeps the raw sign-in URL for tests.
 *
 * Hard rule: never log the URL itself — it is a bearer token until
 * expiry. For the same reason the outbox never records in production
 * (PK55-007): a deployed process keeps no sign-in link in memory.
 */

export interface SentMagicLink {
  email: string;
  url: string;
  sentAt: Date;
  /** Locale picked for the email body. */
  locale: Locale;
}

const inMemoryOutbox: SentMagicLink[] = [];

function record(entry: SentMagicLink): void {
  if (process.env.NODE_ENV === "production") return;
  inMemoryOutbox.push(entry);
  if (inMemoryOutbox.length > 100) {
    inMemoryOutbox.splice(0, inMemoryOutbox.length - 100);
  }
}

export async function sendMagicLinkEmail(opts: {
  email: string;
  url: string;
  locale?: Locale;
}): Promise<void> {
  const locale = opts.locale ?? defaultLocale;
  record({
    email: opts.email,
    url: opts.url,
    sentAt: new Date(),
    locale,
  });

  const result = await sendEmail({
    kind: "magicLink",
    to: opts.email,
    locale,
    signInUrl: opts.url,
  });

  if (!result.ok) {
    // Log only the masked recipient + URL origin. NEVER the token.
    console.warn("magic link email send failed", {
      to: maskEmail(opts.email),
      origin: urlOrigin(opts.url),
      reason: result.reason,
    });
  }
}

/** Test-only inspector. Returns a copy so callers cannot mutate state. */
export function __getMagicLinkOutbox(): readonly SentMagicLink[] {
  return [...inMemoryOutbox];
}

/** Test-only reset. */
export function __resetMagicLinkOutbox(): void {
  inMemoryOutbox.length = 0;
}
