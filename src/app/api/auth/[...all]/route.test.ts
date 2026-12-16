import { describe, expect, it, vi } from "vitest";

const authHandler = vi.hoisted(() =>
  vi.fn(async () => Response.json({ status: true })),
);
const wrap = vi.hoisted(() => vi.fn((handler: typeof authHandler) => handler));

vi.mock("@/server/auth/auth", () => ({ auth: { handler: authHandler } }));
vi.mock("@/server/auth/sign-in-rate-limit", () => ({
  withSignInRateLimit: wrap,
}));

import { GET, POST } from "./route";

describe("better-auth route wiring", () => {
  it("wraps the handler once and exports it for GET and POST", async () => {
    expect(wrap).toHaveBeenCalledOnce();
    expect(GET).toBe(POST);
    const request = new Request("http://localhost/api/auth/session");
    await expect(GET(request)).resolves.toHaveProperty("status", 200);
    expect(authHandler).toHaveBeenCalledWith(request);
  });
});
