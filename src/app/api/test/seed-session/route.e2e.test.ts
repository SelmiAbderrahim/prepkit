import { createHash } from "node:crypto";

import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Route-handler unit test for the e2e session seeder. better-auth and the
 * database are stubbed: what matters here is the *gate* (the route must not
 * exist unless BOTH `E2E_ENABLED=true` and the shared secret are present)
 * and that a role is written only when the caller asks for one.
 *
 * The build-time half of the gate — this module being `route.e2e.ts`, which
 * is only a route while `next.config.mjs` has `e2e.ts` in `pageExtensions`
 * — cannot be exercised from Vitest; it is asserted by the fact that a
 * production build produces no `/api/test/seed-session` entry at all.
 */

const signUpEmail = vi.fn();
const signInEmail = vi.fn();

vi.mock("@/server/auth/auth", () => ({
  auth: {
    api: {
      signUpEmail: (...args: unknown[]) => signUpEmail(...args),
      signInEmail: (...args: unknown[]) => signInEmail(...args),
    },
  },
}));

const values = vi.fn();

vi.mock("@/server/db/client", () => ({
  db: {
    insert: () => ({ values: (v: unknown) => values(v) }),
  },
}));

const SECRET = "e2e-seed-secret-for-unit-tests-only";

function authResponse(userId: string | null, ok = true) {
  return new Response(JSON.stringify(userId ? { user: { id: userId } } : {}), {
    status: ok ? 200 : 400,
    headers: {
      "content-type": "application/json",
      "set-cookie": "better-auth.session_token=fixture; Path=/; HttpOnly",
    },
  });
}

/** The route's own derivation, restated so a change to it fails here. */
const DERIVED_FIXTURE_PASSWORD = createHash("sha256")
  .update(`e2e-fixture:${SECRET}`)
  .digest("hex");

async function post(headers: Record<string, string>, body?: unknown) {
  const { POST } = await import("./route.e2e");
  return POST(
    new Request("http://localhost/api/test/seed-session", {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: body === undefined ? "not json" : JSON.stringify(body),
    }),
  );
}

beforeEach(() => {
  signUpEmail.mockReset();
  signInEmail.mockReset();
  values
    .mockReset()
    .mockReturnValue({ onConflictDoUpdate: () => Promise.resolve() });
  process.env.E2E_ENABLED = "true";
  process.env.E2E_SEED_SECRET = SECRET;
});

describe("POST /api/test/seed-session", () => {
  it("404s when E2E_SEED_SECRET is unset", async () => {
    delete process.env.E2E_SEED_SECRET;
    const res = await post({ "x-e2e-seed-secret": SECRET });
    expect(res.status).toBe(404);
    expect(signUpEmail).not.toHaveBeenCalled();
  });

  it("404s when E2E_SEED_SECRET is too short to be a real lock", async () => {
    process.env.E2E_SEED_SECRET = "short";
    const res = await post({ "x-e2e-seed-secret": "short" });
    expect(res.status).toBe(404);
    expect(signUpEmail).not.toHaveBeenCalled();
  });

  it("404s with a correct secret when E2E_ENABLED is not set", async () => {
    // The leak case this guard exists for: `E2E_SEED_SECRET` reaches a
    // production environment and the caller presents it correctly. Without
    // the deploy-environment flag the route still does not exist.
    delete process.env.E2E_ENABLED;
    const res = await post({ "x-e2e-seed-secret": SECRET });
    expect(res.status).toBe(404);
    expect(signUpEmail).not.toHaveBeenCalled();
  });

  it("404s with a correct secret when E2E_ENABLED is explicitly false", async () => {
    process.env.E2E_ENABLED = "false";
    const res = await post({ "x-e2e-seed-secret": SECRET });
    expect(res.status).toBe(404);
    expect(signUpEmail).not.toHaveBeenCalled();
  });

  it("404s when the header is missing", async () => {
    const res = await post({});
    expect(res.status).toBe(404);
    expect(signUpEmail).not.toHaveBeenCalled();
  });

  it("404s on a wrong secret of the same length", async () => {
    const wrong = `${"x".repeat(SECRET.length - 1)}y`;
    const res = await post({ "x-e2e-seed-secret": wrong });
    expect(res.status).toBe(404);
    expect(signUpEmail).not.toHaveBeenCalled();
  });

  it("404s on a wrong secret of a different length", async () => {
    // `timingSafeEqual` throws on unequal buffer lengths, so the length
    // check in front of it has to reject rather than compare.
    const res = await post({ "x-e2e-seed-secret": `${SECRET}extra` });
    expect(res.status).toBe(404);
    expect(signUpEmail).not.toHaveBeenCalled();
  });

  it("signs up, returns the auth cookie, and writes nothing else", async () => {
    signUpEmail.mockResolvedValue(authResponse("user-1"));
    const res = await post(
      { "x-e2e-seed-secret": SECRET },
      { email: "seed@example.test", password: "explicit-password" },
    );

    expect(res.status).toBe(200);
    expect(res.headers.get("set-cookie")).toContain(
      "better-auth.session_token",
    );
    expect(signUpEmail).toHaveBeenCalledWith({
      body: {
        email: "seed@example.test",
        password: "explicit-password",
        name: "E2E Fixture",
      },
      asResponse: true,
    });
    expect(values).not.toHaveBeenCalled();
  });

  it("falls back to sign-in when the fixture user already exists", async () => {
    signUpEmail.mockRejectedValue(new Error("user already exists"));
    signInEmail.mockResolvedValue(authResponse("user-1"));

    const res = await post({ "x-e2e-seed-secret": SECRET });

    expect(res.status).toBe(200);
    expect(signInEmail).toHaveBeenCalled();
    expect(values).not.toHaveBeenCalled();
  });

  it("defaults the fixture credentials when the body is not JSON", async () => {
    signUpEmail.mockResolvedValue(authResponse("user-1"));
    await post({ "x-e2e-seed-secret": SECRET });
    expect(signUpEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        body: expect.objectContaining({
          email: "e2e-fixture@example.test",
          // Derived from the seed secret, never a constant in the source —
          // a fixture row left in a long-lived database is then not
          // sign-in-able by anyone who can read this repository.
          password: DERIVED_FIXTURE_PASSWORD,
        }),
      }),
    );
  });

  it("skips role seeding when the auth payload carries no user id", async () => {
    signUpEmail.mockResolvedValue(authResponse(null));
    const res = await post(
      { "x-e2e-seed-secret": SECRET },
      { prepkitRole: "admin" },
    );
    expect(res.status).toBe(200);
    expect(values).not.toHaveBeenCalled();
  });

  it("500s when both sign-up and sign-in fail", async () => {
    signUpEmail.mockResolvedValue(authResponse("user-1", false));
    signInEmail.mockRejectedValue(new Error("nope"));
    const res = await post({ "x-e2e-seed-secret": SECRET });
    expect(res.status).toBe(500);
  });

  it.each(["user", "moderator", "admin"] as const)(
    "seeds the %s PrepKit role fixture",
    async (prepkitRole) => {
      signUpEmail.mockResolvedValue(authResponse("user-1"));
      const res = await post({ "x-e2e-seed-secret": SECRET }, { prepkitRole });
      expect(res.status).toBe(200);
      expect(values).toHaveBeenCalledWith({
        userId: "user-1",
        role: prepkitRole,
      });
    },
  );
});
