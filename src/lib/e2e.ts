/**
 * Deploy-environment gate for the test-only e2e surface.
 *
 * `E2E_ENABLED` is a master switch that defaults OFF and must be the literal
 * `"true"`. It locks the surface twice over, so no single leaked value can
 * re-open a test-only capability on a production deploy:
 *
 *   1. BUILD — test-only route modules are named `route.e2e.ts`, which Next
 *      treats as a route only when `pageExtensions` says so, and
 *      `next.config.ts` adds `e2e.ts` only for `E2E_ENABLED=true`. A
 *      production build therefore never compiles
 *      `src/app/api/test/seed-session/route.e2e.ts` into `output: standalone`
 *      — the path 404s from the router, with no session-minting code in the
 *      image to reach at all.
 *   2. RUNTIME — `e2eEnabled()` is checked again inside the handler, so an
 *      image that *was* built with the flag (a CI image promoted by mistake)
 *      still refuses unless the deploy also sets it.
 *
 * The shared secret sits on top of both: `e2eSeedSecret()` returns it only
 * when the surface is unlocked, and the route compares it timing-safely.
 *
 * `NODE_ENV` is deliberately not part of any of this. Playwright's CI
 * `webServer` runs `pnpm build && pnpm start`, and `next start` sets
 * `NODE_ENV=production` — an env-name check would disable the route in the
 * one run that needs it. The explicit flag is the deploy-environment signal.
 *
 * Kept dependency-free (a plain `process.env`-shaped argument, never
 * `@/lib/env`) so a route handler can import it from the jsdom unit
 * environment without tripping t3-env's client guard.
 */

/** Shortest `E2E_SEED_SECRET` accepted. Mirrors the zod schema in `env.ts`. */
export const E2E_MIN_SECRET_LENGTH = 24;

/**
 * The subset of the environment this module reads. Both members are
 * optional, so TypeScript's weak-type check rejects a bare `process.env`
 * (an index signature declares neither key) — a caller holding one names
 * the two fields explicitly.
 */
export type E2EEnv = {
  E2E_ENABLED?: string | undefined;
  E2E_SEED_SECRET?: string | undefined;
};

/** True only for an explicit `E2E_ENABLED=true`. Anything else is off. */
export function e2eEnabled(source: E2EEnv): boolean {
  return source.E2E_ENABLED === "true";
}

/**
 * The seed secret when the e2e surface is unlocked *and* the secret is long
 * enough to be a real lock; `null` otherwise. A `null` means "this capability
 * does not exist" — callers must answer 404, never 401/403, which would
 * confirm the route is there.
 */
export function e2eSeedSecret(source: E2EEnv): string | null {
  if (!e2eEnabled(source)) return null;
  const secret = source.E2E_SEED_SECRET;
  if (!secret || secret.length < E2E_MIN_SECRET_LENGTH) return null;
  return secret;
}
