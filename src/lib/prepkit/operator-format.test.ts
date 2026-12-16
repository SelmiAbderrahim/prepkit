import { describe, expect, it } from "vitest";

import { locales } from "@/lib/i18n/config";

import { countryDisplayName, formatShareCapital } from "./operator-format";

describe("operator fact formatting (prompt 71 P2.3)", () => {
  it.each(locales)(
    "formats 15 000 TND whole, without decimals, in %s",
    (locale) => {
      const text = formatShareCapital("15000000", "TND", locale);
      expect(text).not.toBeNull();
      // The same value Intl gives for 15000 TND with no fraction digits.
      expect(text).toBe(
        new Intl.NumberFormat(locale, {
          style: "currency",
          currency: "TND",
          maximumFractionDigits: 0,
          minimumFractionDigits: 0,
        }).format(15000),
      );
      // Digits only from the whole amount (locale digits normalised).
      const ascii = (text ?? "").replace(/[٠-٩]/g, (d) =>
        String(d.charCodeAt(0) - 0x0660),
      );
      expect(ascii.replace(/\D/g, "")).toBe("15000");
    },
  );

  it("keeps the currency precision for a fractional amount", () => {
    expect(formatShareCapital("15000500", "TND", "en")).toBe(
      new Intl.NumberFormat("en", {
        style: "currency",
        currency: "TND",
        minimumFractionDigits: 3,
      }).format(15000.5),
    );
    expect(formatShareCapital("1050", "USD", "en")).toBe("$10.50");
    expect(formatShareCapital("1000", "USD", "en")).toBe("$10");
  });

  it.each([
    [null, "TND"],
    ["15000000", null],
    ["-5", "TND"],
    ["4.5", "TND"],
    ["abc", "TND"],
    ["15000000", "tnd"],
    ["15000000", "TN"],
  ])("refuses %s %s", (amount, currency) => {
    expect(formatShareCapital(amount, currency, "en")).toBeNull();
  });

  it("names the country per locale and refuses a bad code", () => {
    expect(countryDisplayName("TN", "en")).toBe("Tunisia");
    expect(countryDisplayName("TN", "fr")).toBe("Tunisie");
    expect(countryDisplayName("TN", "de")).toBe("Tunesien");
    for (const locale of locales)
      expect(countryDisplayName("TN", locale)).toBeTruthy();
    expect(countryDisplayName("tn", "en")).toBeNull();
    expect(countryDisplayName("TUN", "en")).toBeNull();
    expect(countryDisplayName(null, "en")).toBeNull();
  });
});
