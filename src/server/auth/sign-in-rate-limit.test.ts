import { createHash } from "node:crypto";

import { beforeEach, describe, expect, it, vi } from "vitest";

const checkRateLimit = vi.hoisted(() => vi.fn());
vi.mock("@/server/prepkit/rate-limits", () => ({
  checkPrepkitRateLimit: checkRateLimit,
}));

import { withSignInRateLimit } from "./sign-in-rate-limit";

function request(
  path: string,
  init: {
    method?: string;
    body?: string;
    headers?: Record<string, string>;
  } = {},
) {
  return new Request(`http://localhost${path}`, {
    method: init.method ?? "POST",
    body: init.body,
    headers: {
      "content-type": "application/json",
      "x-real-ip": "203.0.113.9",
      ...init.headers,
    },
  });
}

beforeEach(() => {
  checkRateLimit.mockReset().mockResolvedValue({
    ok: true,
    remaining: 1,
    retryAfterMs: 0,
  });
});

describe("magic-link sign-in rate limiting", () => {
  it("passes non-POST and non-magic-link requests through untouched", async () => {
    const handler = vi.fn(async () => new Response("handled", { status: 201 }));
    const wrapped = withSignInRateLimit(handler);
    for (const req of [
      request("/api/auth/sign-in/magic-link", { method: "GET" }),
      request("/api/auth/session", { body: "{}" }),
    ]) {
      await expect(wrapped(req)).resolves.toHaveProperty("status", 201);
    }
    expect(handler).toHaveBeenCalledTimes(2);
    expect(checkRateLimit).not.toHaveBeenCalled();
  });

  it("normalizes and hashes email without putting it in a Redis subject", async () => {
    const handler = vi.fn(async () => Response.json({ status: true }));
    const wrapped = withSignInRateLimit(handler);
    await wrapped(
      request("/api/auth/sign-in/magic-link/", {
        body: JSON.stringify({ email: "  MEMBER@Example.Test " }),
      }),
    );
    expect(checkRateLimit).toHaveBeenCalledWith("prepkit.auth.signIn", {
      ip: "203.0.113.9",
      subject: createHash("sha256").update("member@example.test").digest("hex"),
    });
    expect(JSON.stringify(checkRateLimit.mock.calls)).not.toContain(
      "member@example.test",
    );
  });

  it.each([
    ["not json", null],
    [JSON.stringify({}), null],
    [JSON.stringify({ email: 1 }), null],
    [JSON.stringify({ email: "   " }), null],
  ])(
    "still applies the IP budget to malformed/missing email body %s",
    async (body, subject) => {
      const handler = vi.fn(async () => new Response("handled"));
      await withSignInRateLimit(handler)(
        request("/api/auth/sign-in/magic-link", { body }),
      );
      expect(checkRateLimit).toHaveBeenCalledWith("prepkit.auth.signIn", {
        ip: "203.0.113.9",
        subject,
      });
    },
  );

  it("returns a uniform localized 429 with Retry-After and never calls auth", async () => {
    checkRateLimit.mockResolvedValue({
      ok: false,
      remaining: 0,
      retryAfterMs: 900_001,
    });
    const handler = vi.fn(async () => Response.json({ status: true }));
    const response = await withSignInRateLimit(handler)(
      request("/api/auth/sign-in/magic-link", {
        body: JSON.stringify({ email: "unknown@example.test" }),
        headers: { cookie: "NEXT_LOCALE=ar" },
      }),
    );
    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("901");
    expect(await response.json()).toEqual({
      code: "TOO_MANY_REQUESTS",
      message: "عدد كبير من الطلبات. يرجى التمهل والمحاولة مرة أخرى بعد قليل.",
    });
    expect(handler).not.toHaveBeenCalled();
  });

  it("does not reveal whether an account exists", async () => {
    const handler = vi.fn(async () => Response.json({ status: true }));
    const wrapped = withSignInRateLimit(handler);
    const bodies = [];
    for (const email of ["existing@example.test", "unknown@example.test"]) {
      const response = await wrapped(
        request("/api/auth/sign-in/magic-link", {
          body: JSON.stringify({ email }),
        }),
      );
      bodies.push({ status: response.status, body: await response.text() });
    }
    expect(bodies[0]).toEqual(bodies[1]);
    expect(bodies[0]).toEqual({ status: 200, body: '{"status":true}' });
  });
});
