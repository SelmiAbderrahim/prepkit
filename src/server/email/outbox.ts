import "server-only";

import type { Locale } from "@/lib/i18n/config";

/**
 * In-memory captured-emails ledger.
 *
 * Used by tests and the dev-without-Resend path so we can assert (or
 * eyeball) what would have been delivered. NEVER use this in production
 * — the real send pipeline talks to Resend. Bounded to 200 entries so a
 * runaway loop in a suite cannot blow up memory.
 *
 * We capture the minimal envelope plus the rendered HTML/text. We
 * deliberately keep this LOCAL (process-only) so accidental imports
 * into a Client Component fail at build time via `server-only`.
 */
export interface OutboxEntry {
  to: string;
  subject: string;
  html: string;
  text: string;
  locale: Locale;
  kind:
    | "magicLink"
    | "submissionVerify"
    | "submissionDecision"
    | "newsletterConfirm"
    | "newsletterUnsubscribed"
    | "notification";
  /** Present only for messages that carry list headers (prompt 41). */
  headers?: Record<string, string>;
  sentAt: Date;
}

const outbox: OutboxEntry[] = [];

export function record(entry: OutboxEntry): void {
  // Rendered bodies carry sign-in, confirmation, and manage links, which are
  // bearer credentials until they expire. Production keeps none (PK55-007).
  if (process.env.NODE_ENV === "production") return;
  outbox.push(entry);
  if (outbox.length > 200) outbox.splice(0, outbox.length - 200);
}

/** Test-only inspector. Returns a copy so callers cannot mutate state. */
export function __getEmailOutbox(): readonly OutboxEntry[] {
  return [...outbox];
}

/** Test-only reset. */
export function __resetEmailOutbox(): void {
  outbox.length = 0;
}
