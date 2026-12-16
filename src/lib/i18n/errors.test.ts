import { describe, expect, it } from "vitest";

import { locales } from "@/lib/i18n/config";
import {
  type ErrorKey,
  errorMessages,
  localeFromHeaders,
  translateError,
} from "@/lib/i18n/errors";

describe("errorMessages dictionary", () => {
  it("has a non-empty value for every key in all 8 locales", () => {
    for (const key of Object.keys(errorMessages) as ErrorKey[]) {
      for (const locale of locales) {
        const value = errorMessages[key][locale];
        expect(
          typeof value === "string" && value.length > 0,
          `errorMessages.${key}.${locale} must be a non-empty string`,
        ).toBe(true);
      }
    }
  });

  it("includes the keys introduced by recent features", () => {
    const required: ErrorKey[] = [
      "unauthorized",
      "forbidden",
      "notFound",
      "badRequest",
      "internal",
      "tooManyRequests",
      "interviewValidation",
      "roadmapConflict",
      "supportNotFound",
    ];
    for (const key of required) {
      expect(
        errorMessages[key],
        `missing required error key ${key}`,
      ).toBeDefined();
    }
  });
});

describe("translateError()", () => {
  it("returns the locale-specific message", () => {
    expect(translateError("unauthorized", "en")).toBe(
      "You must be signed in to do this.",
    );
    expect(translateError("unauthorized", "fr")).toMatch(/connecté/);
    expect(translateError("unauthorized", "ar")).toMatch(/تسجيل/);
    expect(translateError("unauthorized", "ja")).toMatch(/サインイン/);
    expect(translateError("tooManyRequests", "de")).toMatch(/Anfragen/);
  });

  it("falls back to English when the locale entry is missing", () => {
    expect(translateError("internal")).toBe(errorMessages.internal.en);
  });
});

describe("localeFromHeaders()", () => {
  function headers(init: Record<string, string>) {
    return new Headers(init);
  }

  it("uses the NEXT_LOCALE cookie without a localized referer", () => {
    expect(
      localeFromHeaders(headers({ cookie: "NEXT_LOCALE=fr; foo=bar" })),
    ).toBe("fr");
  });

  it("prefers the page on screen over a stored choice (P1-1)", () => {
    expect(
      localeFromHeaders(
        headers({
          cookie: "NEXT_LOCALE=fr",
          referer: "https://example.com/ja/member/settings",
        }),
      ),
    ).toBe("ja");
  });

  it("falls through to the referer path prefix", () => {
    expect(
      localeFromHeaders(
        headers({ referer: "https://example.com/de/dashboard" }),
      ),
    ).toBe("de");
  });

  it("falls through to Accept-Language", () => {
    expect(
      localeFromHeaders(
        headers({ "accept-language": "ja-JP,ja;q=0.9,en;q=0.5" }),
      ),
    ).toBe("ja");
  });

  it("defaults to English when nothing matches", () => {
    expect(localeFromHeaders(headers({}))).toBe("en");
    expect(localeFromHeaders(headers({ "accept-language": "xx-YY" }))).toBe(
      "en",
    );
  });
});
