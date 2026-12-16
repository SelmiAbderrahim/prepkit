import { describe, expect, it } from "vitest";

import {
  LOCALE_COOKIE_MAX_AGE,
  localeCookieString,
  preferredLocaleRedirect,
  readLocaleCookie,
} from "./locale-preference";

describe("locale preference (P1-1)", () => {
  it("writes and clears the device choice", () => {
    expect(localeCookieString("fr", true)).toBe(
      `NEXT_LOCALE=fr; Path=/; Max-Age=${LOCALE_COOKIE_MAX_AGE}; SameSite=Lax; Secure`,
    );
    expect(localeCookieString(null, false)).toBe(
      "NEXT_LOCALE=; Path=/; Max-Age=0; SameSite=Lax",
    );
  });

  it("reads only a supported locale", () => {
    expect(readLocaleCookie("a=1; NEXT_LOCALE=ar; b=2")).toBe("ar");
    expect(readLocaleCookie("NEXT_LOCALE=xx")).toBeNull();
    expect(readLocaleCookie("NEXT_LOCALE=")).toBeNull();
    expect(readLocaleCookie("")).toBeNull();
  });

  it("sends a bare URL to the stored locale and leaves prefixed URLs alone", () => {
    expect(preferredLocaleRedirect("/", "", "ja")).toBe("/ja");
    expect(preferredLocaleRedirect("/search", "?q=graph", "de")).toBe(
      "/de/search?q=graph",
    );
    expect(preferredLocaleRedirect("/en/search", "", "de")).toBeNull();
    expect(preferredLocaleRedirect("/ar", "", "de")).toBeNull();
    expect(preferredLocaleRedirect("/search", "", undefined)).toBeNull();
    expect(preferredLocaleRedirect("/search", "", "xx")).toBeNull();
  });
});
