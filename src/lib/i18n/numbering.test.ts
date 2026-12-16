import { describe, expect, it } from "vitest";

import { withLatinDigits } from "./numbering";

describe("withLatinDigits", () => {
  it("appends the BCP 47 latn numbering-system extension", () => {
    expect(withLatinDigits("ar")).toBe("ar-u-nu-latn");
    expect(withLatinDigits("zh-Hans")).toBe("zh-Hans-u-nu-latn");
  });

  it("resolves to latn digits in Intl regardless of the engine default", () => {
    for (const locale of ["en", "es", "fr", "de", "ar", "ru", "zh", "ja"]) {
      expect(
        new Intl.NumberFormat(withLatinDigits(locale)).resolvedOptions()
          .numberingSystem,
      ).toBe("latn");
      expect(
        new Intl.DateTimeFormat(withLatinDigits(locale)).resolvedOptions()
          .numberingSystem,
      ).toBe("latn");
    }
  });

  it("pins digits without translating the surrounding text away", () => {
    const money = new Intl.NumberFormat(withLatinDigits("ar"), {
      style: "currency",
      currency: "USD",
    }).format(4000);
    expect(money).toContain("4,000.00");
    expect(money).not.toMatch(/[٠-٩]/);

    const date = new Intl.DateTimeFormat(withLatinDigits("ar"), {
      year: "numeric",
      month: "long",
      day: "numeric",
      timeZone: "UTC",
    }).format(new Date(Date.UTC(2026, 5, 20)));
    // Month name stays Arabic; only the digits are pinned.
    expect(date).toMatch(/يونيو/);
    expect(date).toContain("2026");
    expect(date).not.toMatch(/[٠-٩]/);
  });
});
