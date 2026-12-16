import "server-only";

import { liveEmailBlock } from "./guard";
import { maskEmail, redact } from "./redact";

/**
 * Thin HTTP wrapper around the Resend `POST /emails` endpoint.
 *
 * Why fetch and not the `resend` npm SDK:
 *   - We need exactly one call (`emails.send`). The SDK adds ~50kb
 *     to the API image and a transitive `cross-fetch` shim that
 *     conflicts with Next's polyfill.
 *   - Using `fetch` means the client is trivially injectable in tests
 *     — we pass a stubbed `fetch` impl through `createResendClient`.
 *
 * SAFETY:
 *   - The API key reaches the wire only as an `Authorization` header.
 *     It is read from validated env (`RESEND_API_KEY`) and never logged.
 *   - We never put the recipient address, subject, or body content in
 *     a log line — only the masked email + status.
 *   - On a non-2xx response or network failure, we return a structured
 *     failure object; the caller decides whether to swallow or surface.
 *     We do NOT throw, so a flaky Resend never breaks the webhook
 *     fulfillment that triggered the send.
 */

export interface ResendSendInput {
  from: string;
  to: string;
  subject: string;
  html: string;
  text: string;
  replyTo?: string;
  /** Resend tags — strictly category metadata, NO sensitive data. */
  tags?: { name: string; value: string }[];
  /**
   * Extra message headers. Prompt 41 uses only `List-Unsubscribe` and
   * `List-Unsubscribe-Post` (RFC 8058 one-click unsubscribe).
   */
  headers?: Record<string, string>;
}

export type ResendSendResult =
  | { ok: true; id: string }
  | { ok: false; status: number; reason: string };

export interface ResendClient {
  send(input: ResendSendInput): Promise<ResendSendResult>;
}

interface ClientOpts {
  apiKey: string;
  fetchImpl?: typeof fetch;
  endpoint?: string;
}

const DEFAULT_ENDPOINT = "https://api.resend.com/emails";

export function createResendClient(opts: ClientOpts): ResendClient {
  if (!opts.apiKey || opts.apiKey.length < 8) {
    throw new Error("createResendClient: apiKey missing");
  }
  const endpoint = opts.endpoint ?? DEFAULT_ENDPOINT;
  const f = opts.fetchImpl ?? fetch;

  return {
    async send(input) {
      // An injected fetch is a test double; the real network is guarded.
      const blocked = opts.fetchImpl ? null : liveEmailBlock(input.to);
      if (blocked) {
        console.warn("resend send blocked", {
          to: maskEmail(input.to),
          reason: blocked,
        });
        return { ok: false, status: 0, reason: blocked };
      }
      try {
        const res = await f(endpoint, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${opts.apiKey}`,
          },
          body: JSON.stringify({
            from: input.from,
            to: input.to,
            subject: input.subject,
            html: input.html,
            text: input.text,
            reply_to: input.replyTo,
            tags: input.tags,
            headers: input.headers,
          }),
        });
        if (!res.ok) {
          const body = await res.text().catch(() => "");
          // Strip any high-entropy markers in case Resend echoes our
          // input back in the error body.
          const reason = redact(body).slice(0, 200);
          console.warn("resend send failed", {
            to: maskEmail(input.to),
            status: res.status,
            reason,
          });
          return { ok: false, status: res.status, reason };
        }
        const json = (await res.json().catch(() => ({}))) as {
          id?: string;
        };
        return { ok: true, id: json.id ?? "" };
      } catch (err) {
        console.warn("resend send threw", {
          to: maskEmail(input.to),
          name: err instanceof Error ? err.name : "unknown",
        });
        return {
          ok: false,
          status: 0,
          reason: err instanceof Error ? err.name : "network_error",
        };
      }
    },
  };
}

/**
 * Test/dev double — records calls into an array so suites can assert.
 * Never reaches the network. The `failOn` predicate lets a single
 * suite simulate a transient Resend outage without re-mocking fetch.
 */
export function createInMemoryClient(opts?: {
  failOn?: (input: ResendSendInput) => boolean;
}): ResendClient & { calls: ResendSendInput[]; reset(): void } {
  const calls: ResendSendInput[] = [];
  return {
    calls,
    reset() {
      calls.length = 0;
    },
    async send(input) {
      calls.push(input);
      if (opts?.failOn?.(input)) {
        return { ok: false, status: 500, reason: "simulated_failure" };
      }
      return { ok: true, id: `mem_${calls.length}` };
    },
  };
}
