import { createHash, timingSafeEqual } from "node:crypto";

import { NextResponse } from "next/server";

import { e2eSeedSecret } from "@/lib/e2e";
import { auth } from "@/server/auth/auth";
import { db } from "@/server/db/client";
import { memberRoles } from "@/server/db/schema";

/**
 * Test-only session seeder.
 *
 * Member e2e specs need a real, signed better-auth session; the
 * product's default login is a magic link, which would require an inbox in CI.
 * This route signs up (or signs in) a fixture user through better-auth's
 * own server API and returns better-auth's own `Set-Cookie` response, so
 * the browser context ends up with exactly the cookie a real login sets.
 * It can also set the fixture member's role.
 *
 * SECURITY — this route mints an authenticated session for an arbitrary
 * email, so it is locked three deep (see `src/lib/e2e.ts` for the full
 * rationale):
 *
 *   1. Its filename is `route.e2e.ts`, which is a route only when
 *      `next.config.mjs` puts `e2e.ts` in `pageExtensions` — and it does
 *      that only for `E2E_ENABLED=true`. A production build does not
 *      compile this module into `output: standalone` at all, so the code
 *      below is not in the image to be reached.
 *   2. `e2eSeedSecret()` re-checks `E2E_ENABLED` at request time, so an
 *      image that *was* built with the flag still refuses on a deploy that
 *      does not set it. This is the guard that holds if `E2E_SEED_SECRET`
 *      alone ever leaks into a production environment.
 *   3. The shared secret itself, presented in `x-e2e-seed-secret` and
 *      compared with `timingSafeEqual`.
 *
 * Every refusal is a 404 — exactly like a nonexistent path, with no
 * 401/403 that would confirm the route is there.
 *
 * ponytail: `NODE_ENV` is deliberately NOT part of the gate. Playwright's
 * CI `webServer` runs `pnpm build && pnpm start`, and `next start` sets
 * `NODE_ENV=production` — an env-name check would disable the route in
 * the one run that needs it. `E2E_ENABLED` is the deploy-environment
 * signal instead, and it is off unless something explicitly turns it on.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Password for the default fixture account, derived from the seed secret
 * rather than published as a constant — a fixture row left behind in a
 * long-lived database is then not sign-in-able by anyone reading this file.
 *
 * Rotating `E2E_SEED_SECRET` orphans an existing fixture user (sign-up says
 * "already exists", sign-in says "wrong password", the route 500s). CI runs
 * against a throwaway Postgres so it never sees that; on a persistent dev
 * database, delete the fixture user after rotating.
 */
function fixturePassword(secret: string): string {
  return createHash("sha256").update(`e2e-fixture:${secret}`).digest("hex");
}

function secretMatches(provided: string | null, expected: string): boolean {
  if (!provided) return false;
  const a = Buffer.from(provided, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export async function POST(req: Request): Promise<Response> {
  // Read `process.env` directly (not `@/lib/env`) so the jsdom unit-test
  // environment doesn't trip t3-env's client guard —  `e2eSeedSecret` returns null unless BOTH
  // `E2E_ENABLED=true` and a ≥24-char secret are present.
  const expected = e2eSeedSecret({
    E2E_ENABLED: process.env.E2E_ENABLED,
    E2E_SEED_SECRET: process.env.E2E_SEED_SECRET,
  });
  if (!expected) {
    return new NextResponse("not found", { status: 404 });
  }
  if (!secretMatches(req.headers.get("x-e2e-seed-secret"), expected)) {
    return new NextResponse("not found", { status: 404 });
  }

  const parsed = (await req.json().catch(() => null)) as {
    email?: string;
    password?: string;
    /** Prompt-30 shell fixtures only; never accepted by a production route. */
    prepkitRole?: "user" | "moderator" | "admin";
  } | null;
  const email = parsed?.email ?? "e2e-fixture@example.test";
  const password = parsed?.password ?? fixturePassword(expected);
  const body = { email, password, name: "E2E Fixture" };

  // First run signs up; every later run signs in. better-auth rejects a
  // duplicate email, so a failed sign-up is the expected steady state.
  let res = await auth.api
    .signUpEmail({ body, asResponse: true })
    .catch(() => null);
  if (!res || !res.ok) {
    res = await auth.api
      .signInEmail({ body, asResponse: true })
      .catch(() => null);
  }
  if (!res || !res.ok) {
    return new NextResponse("seed failed", { status: 500 });
  }

  const payload = (await res
    .clone()
    .json()
    .catch(() => null)) as { user?: { id?: string } } | null;
  const userId = payload?.user?.id;
  if (userId) {
    if (parsed?.prepkitRole) {
      await db
        .insert(memberRoles)
        .values({ userId, role: parsed.prepkitRole })
        .onConflictDoUpdate({
          target: memberRoles.userId,
          set: { role: parsed.prepkitRole, updatedAt: new Date() },
        });
    }
  }

  return res;
}
