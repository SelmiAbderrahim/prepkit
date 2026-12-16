// @vitest-environment node

import { describe, expect, it } from "vitest";

import {
  clearAnonymousState,
  clearSessionScopedState,
  markLinkConsumed,
  readAnonymousHandoff,
  readAnonymousState,
  readSignInEmail,
  rememberSignInEmail,
  saveAnonymousHandoff,
  saveAnonymousState,
  wasLinkConsumed,
} from "./anonymous-state";

describe("anonymous state outside a browser", () => {
  it("fails closed without either Web Storage surface", () => {
    expect(saveAnonymousState("searchFilters", {})).toBe(false);
    expect(readAnonymousState("searchFilters")).toBeNull();
    // No server-side memory: a handoff never outlives a request on the server.
    expect(saveAnonymousHandoff("interviewDraft", { answer: "x" })).toBe(
      "unavailable",
    );
    expect(readAnonymousHandoff("interviewDraft")).toBeNull();
    expect(() => clearAnonymousState()).not.toThrow();
    expect(() => clearSessionScopedState()).not.toThrow();
    expect(() => rememberSignInEmail("fixture@example.invalid")).not.toThrow();
    expect(readSignInEmail()).toBeNull();
    expect(() => markLinkConsumed("fixture")).not.toThrow();
    expect(wasLinkConsumed("fixture")).toBe(false);
  });
});
