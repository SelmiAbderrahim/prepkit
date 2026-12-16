import "server-only";

import type { Locale } from "@/lib/i18n/config";
import { defaultLocale } from "@/lib/i18n/config";

import {
  type ResendClient,
  type ResendSendResult,
  createInMemoryClient,
  createResendClient,
} from "./client";
import { record } from "./outbox";
import { maskEmail } from "./redact";
import type { RenderedEmail } from "./templates/layout";
import { renderMagicLink } from "./templates/magic-link";
import {
  renderNewsletterConfirmation,
  renderNewsletterUnsubscribed,
} from "./templates/newsletter";
import {
  renderSubmissionDecision,
  renderSubmissionVerification,
} from "./templates/submission";

/**
 * `sendEmail` is the only public surface that the rest of the app uses
 * to deliver a transactional message. It owns:
 *
 *   - Picking the right template renderer per `kind`.
 *   - Capturing the rendered envelope in the in-memory outbox for
 *     tests / dev.
 *   - Handing the envelope to the Resend client (or a stub).
 *   - Swallowing failures so the caller (a webhook handler or auth
 *     procedure) is never broken by a transient SMTP/HTTP error.
 *
 * The kind discriminator keeps each template's input strongly typed.
 * Adding a new template means another arm here — never a string-typed
 * `template` parameter.
 */

export type SendInput =
  | { kind: "magicLink"; to: string; locale: Locale; signInUrl: string }
  | {
      kind: "submissionVerify";
      to: string;
      locale: Locale;
      title: string;
      verificationCode: string;
    }
  | {
      kind: "submissionDecision";
      to: string;
      locale: Locale;
      title: string;
      decision: "approved" | "rejected" | "needs_changes";
      notes: string | null;
    }
  | {
      kind: "newsletterConfirm";
      to: string;
      locale: Locale;
      confirmUrl: string;
      manageUrl: string;
      unsubscribeUrl: string;
      /** RFC 8058 one-click endpoint, sent as `List-Unsubscribe`. */
      oneClickUnsubscribeUrl: string;
    }
  | {
      kind: "newsletterUnsubscribed";
      to: string;
      locale: Locale;
      subscribeUrl: string;
    }
  | {
      /**
       * Prompt 67: an opted-in reminder, alert, digest or lifecycle message,
       * rendered by its own template with its unsubscribe link inside.
       */
      kind: "notification";
      to: string;
      locale: Locale;
      rendered: RenderedEmail;
      /** RFC 8058 one-click endpoint, sent as `List-Unsubscribe`. */
      oneClickUnsubscribeUrl: string;
    };

export interface SendResult {
  ok: boolean;
  /** Reason — present only on failure. */
  reason?: string;
}

let injectedClient: ResendClient | null = null;
let cachedClient: ResendClient | null = null;

/** Test seam: override the underlying transport. */
export function __setEmailClientForTesting(client: ResendClient | null): void {
  injectedClient = client;
  cachedClient = null;
}

function resolveClient(): ResendClient {
  if (injectedClient) return injectedClient;
  if (cachedClient) return cachedClient;
  // Read straight from process.env — to avoid tripping
  // the t3-env client guard from a jsdom test process.
  const apiKey = process.env.RESEND_API_KEY;
  if (
    process.env.PLAYWRIGHT_IN_MEMORY_EMAIL === "1" ||
    process.env.VITEST ||
    process.env.NODE_ENV === "test" ||
    !apiKey ||
    apiKey.length < 8
  ) {
    // Dev / test path: the in-memory client records into the outbox
    // wrapper below AND short-circuits real network.
    cachedClient = createInMemoryClient();
  } else {
    cachedClient = createResendClient({ apiKey });
  }
  return cachedClient;
}

function resolveFrom(): string {
  const name = process.env.RESEND_FROM_NAME?.trim() || "App";
  const address = process.env.RESEND_FROM_EMAIL?.trim();
  if (!address) {
    // Default to a noreply on the canonical app host so dev doesn't
    // require a verified domain to render a template.
    const host = (process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000")
      .replace(/^https?:\/\//, "")
      .replace(/\/.*$/, "");
    return `${name} <noreply@${host || "localhost"}>`;
  }
  return `${name} <${address}>`;
}

function renderEnvelope(input: SendInput): {
  rendered: RenderedEmail;
  locale: Locale;
} {
  switch (input.kind) {
    case "magicLink":
      return {
        rendered: renderMagicLink({
          locale: input.locale,
          signInUrl: input.signInUrl,
        }),
        locale: input.locale,
      };
    case "submissionVerify":
      return {
        rendered: renderSubmissionVerification(input),
        locale: input.locale,
      };
    case "submissionDecision":
      return {
        rendered: renderSubmissionDecision(input),
        locale: input.locale,
      };
    case "newsletterConfirm":
      return {
        rendered: renderNewsletterConfirmation(input),
        locale: input.locale,
      };
    case "newsletterUnsubscribed":
      return {
        rendered: renderNewsletterUnsubscribed(input),
        locale: input.locale,
      };
    case "notification":
      return { rendered: input.rendered, locale: input.locale };
  }
}

function tagFor(kind: SendInput["kind"]) {
  return [{ name: "category", value: kind }];
}

/** One-click unsubscribe headers for list mail (RFC 2369 and RFC 8058). */
function headersFor(input: SendInput): Record<string, string> | undefined {
  if (input.kind !== "newsletterConfirm" && input.kind !== "notification")
    return undefined;
  return {
    "List-Unsubscribe": `<${input.oneClickUnsubscribeUrl}>`,
    "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
  };
}

export async function sendEmail(input: SendInput): Promise<SendResult> {
  const to = input.to.trim().toLowerCase();
  if (!to) return { ok: false, reason: "missing_to" };

  const locale = (input as { locale?: Locale }).locale ?? defaultLocale;
  let rendered: RenderedEmail;
  try {
    ({ rendered } = renderEnvelope(input));
  } catch (err) {
    console.warn("email render failed", {
      kind: input.kind,
      to: maskEmail(to),
      name: err instanceof Error ? err.name : "unknown",
    });
    return { ok: false, reason: "render_failed" };
  }

  // Capture in the outbox FIRST so tests can assert on the rendered
  // payload even if the transport stub fails the send.
  const headers = headersFor(input);
  record({
    to,
    subject: rendered.subject,
    html: rendered.html,
    text: rendered.text,
    locale,
    kind: input.kind,
    ...(headers ? { headers } : {}),
    sentAt: new Date(),
  });

  const client = resolveClient();
  let result: ResendSendResult;
  try {
    result = await client.send({
      from: resolveFrom(),
      to,
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
      tags: tagFor(input.kind),
      ...(headers ? { headers } : {}),
    });
  } catch (err) {
    // Defensive — client.send is documented as never throwing, but
    // future swap-ins shouldn't be able to crash the caller.
    console.warn("email transport threw", {
      kind: input.kind,
      to: maskEmail(to),
      name: err instanceof Error ? err.name : "unknown",
    });
    return { ok: false, reason: "transport_threw" };
  }

  if (!result.ok) {
    return { ok: false, reason: `provider_${result.status || "error"}` };
  }
  return { ok: true };
}
