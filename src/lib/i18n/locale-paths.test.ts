import { type Locale, prefixLocale, stripLocale } from "@/lib/i18n/config";
import { describe, expect, it } from "vitest";

/**
 * Links are built with `stripLocale`/`prefixLocale`: under
 * `localePrefix: "always"` every locale, including the default, is prefixed.
 */
function rewrite(pathname: string, next: Locale): string {
  const bare = stripLocale(pathname) || "/";
  return prefixLocale(bare, next);
}

describe("locale path helpers (localePrefix: always)", () => {
  it("swaps a non-default locale prefix on a nested path", () => {
    expect(rewrite("/es/pricing", "fr")).toBe("/fr/pricing");
  });

  it("prefixes the default locale instead of dropping it", () => {
    expect(rewrite("/de/member", "en")).toBe("/en/member");
  });

  it("adds a prefix when coming from an unprefixed path", () => {
    expect(rewrite("/generator", "ja")).toBe("/ja/generator");
  });

  it("keeps the home route correct across locales", () => {
    expect(rewrite("/ar", "ar")).toBe("/ar");
    expect(rewrite("/ar", "en")).toBe("/en");
    expect(rewrite("/", "ar")).toBe("/ar");
  });

  it("preserves deep nested segments", () => {
    expect(rewrite("/ru/account/billing", "zh")).toBe("/zh/account/billing");
  });
});
