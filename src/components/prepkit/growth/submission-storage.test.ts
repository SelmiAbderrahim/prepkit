import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  SAVED_SUBMISSIONS_KEY,
  forgetSubmission,
  rememberSubmission,
  savedSubmissions,
  statusHref,
} from "./submission-storage";

const one = {
  token: "synthetic-private-token-one",
  title: "Synthetic resource one",
  createdAt: "2026-09-29T12:00:00.000Z",
};

beforeEach(() => localStorage.clear());

describe("submission draft status storage", () => {
  it("keeps private tokens in a locale-prefixed URL fragment", () => {
    expect(statusHref("en", "token with spaces")).toBe(
      "/en/submit/status#token=token%20with%20spaces",
    );
    expect(statusHref("ar", "synthetic-token")).toBe(
      "/ar/submit/status#token=synthetic-token",
    );
  });

  it.each([null, "not json", JSON.stringify({ token: "wrong shape" })])(
    "returns an empty list for unavailable or invalid value %j",
    (raw) => {
      if (raw !== null) localStorage.setItem(SAVED_SUBMISSIONS_KEY, raw);
      expect(savedSubmissions()).toEqual([]);
    },
  );

  it("filters invalid fields and bounds the list to twenty entries", () => {
    localStorage.setItem(
      SAVED_SUBMISSIONS_KEY,
      JSON.stringify([
        { token: 4, title: "invalid", createdAt: "now" },
        ...Array.from({ length: 25 }, (_, index) => ({
          token: `token-${index}`,
          title: `Title ${index}`,
          createdAt: `2026-09-${String(index + 1).padStart(2, "0")}`,
        })),
      ]),
    );
    const saved = savedSubmissions();
    expect(saved).toHaveLength(20);
    expect(saved[0]?.token).toBe("token-0");
    expect(saved.at(-1)?.token).toBe("token-19");
  });

  it("prepends, replaces, and removes a token deterministically", () => {
    rememberSubmission(one);
    rememberSubmission({ ...one, title: "Updated title" });
    rememberSubmission({ ...one, token: "synthetic-private-token-two" });
    expect(savedSubmissions().map((item) => item.title)).toEqual([
      "Synthetic resource one",
      "Updated title",
    ]);
    forgetSubmission(one.token);
    expect(savedSubmissions().map((item) => item.token)).toEqual([
      "synthetic-private-token-two",
    ]);
  });

  it("fails closed when browser storage throws", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new DOMException("denied");
    });
    expect(savedSubmissions()).toEqual([]);
    vi.restoreAllMocks();
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("denied");
    });
    expect(() => rememberSubmission(one)).not.toThrow();
  });
});
