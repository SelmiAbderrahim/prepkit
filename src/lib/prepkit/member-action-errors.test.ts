import { afterEach, describe, expect, it, vi } from "vitest";

import {
  classifyActionError,
  isOffline,
  newRequestId,
} from "./member-action-errors";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("detail action error classification", () => {
  it("prefers the real browser offline state", () => {
    vi.stubGlobal("navigator", { onLine: false });
    expect(isOffline()).toBe(true);
    expect(classifyActionError({ data: { code: "UNAUTHORIZED" } })).toBe(
      "offline",
    );
  });

  it.each([
    [undefined, "retry"],
    [{ data: null }, "retry"],
    [{ data: { code: "UNAUTHORIZED" } }, "signIn"],
    [{ data: { code: "TOO_MANY_REQUESTS" } }, "rateLimit"],
    [{ data: { code: "CONFLICT" } }, "conflict"],
    [{ data: { code: "NOT_FOUND" } }, "gone"],
    [{ data: { code: "BAD_REQUEST" } }, "retry"],
  ] as const)("maps %j to %s", (error, expected) => {
    vi.stubGlobal("navigator", { onLine: true });
    expect(classifyActionError(error)).toBe(expected);
  });

  it("uses a UUID when available and a bounded deterministic fallback", () => {
    vi.stubGlobal("crypto", { randomUUID: () => "fixed-uuid" });
    expect(newRequestId("report")).toBe("report-fixed-uuid");

    vi.stubGlobal("crypto", {});
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-09-27T12:00:00.000Z"));
    vi.spyOn(Math, "random").mockReturnValue(0.25);
    expect(newRequestId("x".repeat(130))).toHaveLength(120);
  });
});
