/**
 * Live-delivery guard for every Resend transport.
 *
 * `make test` exports `.env` (including a real `RESEND_API_KEY`) into the
 * Vitest process, and fixture recipients such as `buyer@test.local` then
 * reached Resend and bounced, hurting sender reputation. Two independent
 * stops close that:
 *
 *   - A test runtime (`VITEST` set, or `NODE_ENV=test`) never talks to
 *     Resend, whatever key is configured.
 *   - An e2e runtime (`E2E_ENABLED=true`, which also turns on the test
 *     seeding routes and never runs in production) never talks to Resend
 *     either (prompt 70 N-3.1: a support request's staff copy goes to the
 *     configured inbox, a real address, and e2e must not deliver it).
 *   - A recipient on a reserved, undeliverable domain (RFC 2606 / RFC 6761:
 *     `.test`, `.local`, `.localhost`, `.invalid`, `.example`, and
 *     `example.com|net|org`) is never sent, in any environment, so e2e runs
 *     against a dev server with a real key cannot bounce either.
 *
 * Returns the reason a send is blocked, or `null` when it may proceed.
 */
export type LiveEmailBlock =
  | "test_runtime"
  | "e2e_runtime"
  | "reserved_recipient";

const RESERVED_DOMAIN =
  /(?:^|\.)(?:test|local|localhost|invalid|example|example\.com|example\.net|example\.org)$/i;

export function isReservedRecipient(to: string): boolean {
  const address = to.match(/<([^<>]+)>\s*$/)?.[1] ?? to;
  const domain = address.trim().split("@").pop()?.toLowerCase() ?? "";
  return RESERVED_DOMAIN.test(domain.replace(/\.$/, ""));
}

export function liveEmailBlock(
  to: string | readonly string[],
  source: Record<string, string | undefined> = process.env,
): LiveEmailBlock | null {
  if (source.VITEST || source.NODE_ENV === "test") return "test_runtime";
  if (source.E2E_ENABLED === "true") return "e2e_runtime";
  const recipients = typeof to === "string" ? [to] : to;
  if (recipients.some(isReservedRecipient)) return "reserved_recipient";
  return null;
}
