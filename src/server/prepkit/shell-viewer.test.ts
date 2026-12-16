import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  session: null as null | {
    user: { id?: string; email?: string | null; name?: string | null };
  },
  sessionError: false,
  cookieNames: [] as string[],
  cookieError: false,
  path: null as string | null,
  headerError: false,
  preferredLocale: null as string | null,
  preferenceError: false,
}));

vi.mock("react", async () => {
  const actual = await vi.importActual<typeof import("react")>("react");
  return {
    ...actual,
    cache: <T extends (...args: never[]) => unknown>(fn: T) => fn,
  };
});
vi.mock("next/headers", () => ({
  cookies: async () => {
    if (state.cookieError) throw new Error("synthetic cookie failure");
    return { getAll: () => state.cookieNames.map((name) => ({ name })) };
  },
  headers: async () => {
    if (state.headerError) throw new Error("synthetic header failure");
    return { get: () => state.path };
  },
}));
vi.mock("@/server/auth/session", () => ({
  getServerSession: async () => {
    if (state.sessionError) throw new Error("synthetic session failure");
    return state.session;
  },
}));

vi.mock("@/server/db/client", () => ({
  db: {
    select: () => ({
      from: () => ({
        where: () => ({
          limit: async () => {
            if (state.preferenceError)
              throw new Error("synthetic preference failure");
            return state.preferredLocale === undefined
              ? []
              : [{ locale: state.preferredLocale }];
          },
        }),
      }),
    }),
  },
}));

import {
  currentRequestPath,
  getShellViewer,
  hasSessionCookie,
} from "./shell-viewer";

beforeEach(() => {
  state.session = null;
  state.sessionError = false;
  state.cookieNames = [];
  state.cookieError = false;
  state.path = null;
  state.headerError = false;
  state.preferredLocale = null;
  state.preferenceError = false;
});

describe("server-resolved shell viewer", () => {
  it.each([
    [[], false],
    [["other"], false],
    [["better-auth.session_token"], true],
    [["__Secure-better-auth.session_token"], true],
  ] as const)("detects session cookie %#", (names, expected) => {
    expect(hasSessionCookie(names)).toBe(expected);
  });

  it("fails closed to anonymous on missing and failed sessions", async () => {
    expect(await getShellViewer()).toEqual({
      status: "anonymous",
      expired: false,
    });
    state.cookieNames = ["better-auth.session_token"];
    expect(await getShellViewer()).toEqual({
      status: "anonymous",
      expired: true,
    });
    state.sessionError = true;
    state.cookieError = true;
    expect(await getShellViewer()).toEqual({
      status: "anonymous",
      expired: false,
    });
  });

  it("resolves the signed-in member on the server", async () => {
    state.session = { user: { id: "fixture-user", email: null, name: null } };
    expect(await getShellViewer()).toEqual({
      status: "member",
      userId: "fixture-user",
      email: "",
      name: "",
      preferredLocale: null,
    });
  });

  it("adds the profile locale and treats a failed or invalid read as none (P1-1)", async () => {
    state.session = { user: { id: "fixture-user" } };
    state.preferredLocale = "fr";
    expect(await getShellViewer()).toMatchObject({ preferredLocale: "fr" });
    state.preferredLocale = "xx";
    expect(await getShellViewer()).toMatchObject({ preferredLocale: null });
    state.preferenceError = true;
    expect(await getShellViewer()).toMatchObject({ preferredLocale: null });
  });

  it("reads the middleware path and returns null on framework failure", async () => {
    state.path = "/ar/member/settings?q=1";
    await expect(currentRequestPath()).resolves.toBe("/ar/member/settings?q=1");
    state.headerError = true;
    await expect(currentRequestPath()).resolves.toBeNull();
  });
});
