import "server-only";

/**
 * Optional bot defense (Turnstile / hCaptcha) verification hook.
 *
 * Activation contract:
 *   - `BOT_DEFENSE_PROVIDER` ∈ {"turnstile", "hcaptcha"} enables checks.
 *   - `BOT_DEFENSE_SECRET` is the provider secret (server-side only).
 *   - When unset, `verifyBotToken` resolves `{ ok: true, skipped: true }`
 *     so call-sites stay branch-free.
 *
 * Wiring is currently only the integration point; routers call this on
 * the preview-heavy endpoints when they decide to require it (e.g. after
 * the rate-limit middleware sees N blocked attempts from the same IP).
 */

export type BotVerifyResult =
  | { ok: true; skipped: boolean; provider?: string }
  | { ok: false; reason: "missing_token" | "verification_failed" };

const ENDPOINTS = {
  turnstile: "https://challenges.cloudflare.com/turnstile/v0/siteverify",
  hcaptcha: "https://hcaptcha.com/siteverify",
} as const;

type Provider = keyof typeof ENDPOINTS;

function readProvider(): Provider | null {
  const p = process.env.BOT_DEFENSE_PROVIDER?.toLowerCase();
  if (p === "turnstile" || p === "hcaptcha") return p;
  return null;
}

/**
 * Verify a client-supplied bot challenge token against the configured
 * provider. Returns `{ ok: true, skipped: true }` when bot defense is
 * disabled — callers don't need to check the env themselves.
 */
export async function verifyBotToken(
  token: string | null | undefined,
  opts?: { remoteip?: string; fetch?: typeof globalThis.fetch },
): Promise<BotVerifyResult> {
  const provider = readProvider();
  if (!provider) return { ok: true, skipped: true };
  const secret = process.env.BOT_DEFENSE_SECRET;
  if (!secret) return { ok: true, skipped: true, provider };
  if (!token) return { ok: false, reason: "missing_token" };

  const fetchImpl = opts?.fetch ?? globalThis.fetch;
  if (typeof fetchImpl !== "function") {
    // No fetch available in this runtime — treat as skipped rather
    // than failing the user out.
    return { ok: true, skipped: true, provider };
  }

  const body = new URLSearchParams({ secret, response: token });
  if (opts?.remoteip) body.set("remoteip", opts.remoteip);

  try {
    const res = await fetchImpl(ENDPOINTS[provider], {
      method: "POST",
      body,
    });
    if (!res.ok) return { ok: false, reason: "verification_failed" };
    const data = (await res.json()) as { success?: boolean };
    if (data?.success === true) return { ok: true, skipped: false, provider };
    return { ok: false, reason: "verification_failed" };
  } catch {
    return { ok: false, reason: "verification_failed" };
  }
}

/** Tiny helper for callers — true iff a provider is configured. */
export function botDefenseEnabled(): boolean {
  return readProvider() !== null && !!process.env.BOT_DEFENSE_SECRET;
}
