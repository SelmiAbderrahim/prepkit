// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(async () => ({ user: { id: "http" } })),
  getServerSession: vi.fn(async () => ({ user: { id: "rsc" } })),
  suspended: new Set<string>(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/server/auth/auth", () => ({
  auth: { api: { getSession: mocks.getSession } },
}));
vi.mock("@/server/auth/session", () => ({
  getServerSession: mocks.getServerSession,
}));
vi.mock("@/server/db/client", () => ({ db: {} }));
vi.mock("@/server/prepkit/suspensions", () => ({
  withoutSuspendedSession: async (
    session: { user?: { id?: string } } | null,
  ) =>
    session?.user?.id && mocks.suspended.has(session.user.id) ? null : session,
}));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "accept-language": "fr" }),
}));

import { createContext } from "./context";

/**
 * Prompt 70 P1-3: `/en/member` read the session, user and role twice per
 * request (once for the shell through `getServerSession`, once for the tRPC
 * server caller). A Server Component context now reuses the request-cached
 * session; the HTTP adapter still resolves its own from its request.
 */
describe("tRPC context session source", () => {
  beforeEach(() => {
    mocks.getSession.mockClear();
    mocks.getServerSession.mockClear();
  });

  it("uses the request-cached session for the Server Component caller", async () => {
    const context = await createContext();
    expect(context.session).toEqual({ user: { id: "rsc" } });
    expect(mocks.getServerSession).toHaveBeenCalledTimes(1);
    expect(mocks.getSession).not.toHaveBeenCalled();
  });

  it("resolves the HTTP request's own session in the route adapter", async () => {
    const req = new Request("http://localhost/api/trpc/x", {
      headers: { cookie: "a=b" },
    });
    const context = await createContext({
      req,
      resHeaders: new Headers(),
      info: {} as never,
    } as never);
    expect(context.session).toEqual({ user: { id: "http" } });
    expect(mocks.getSession).toHaveBeenCalledWith({ headers: req.headers });
    expect(mocks.getServerSession).not.toHaveBeenCalled();
  });

  it("treats a suspended member's HTTP session as anonymous (prompt 71 P4.4)", async () => {
    mocks.suspended.add("http");
    try {
      const context = await createContext({
        req: new Request("https://example.invalid/api/trpc"),
        resHeaders: new Headers(),
      } as never);
      expect(context.session).toBeNull();
    } finally {
      mocks.suspended.clear();
    }
  });
});
