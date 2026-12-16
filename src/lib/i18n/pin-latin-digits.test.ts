import { describe, expect, it } from "vitest";

import { pinLatinDigits } from "./pin-latin-digits";

/** An `Intl` that, like Safari's, resolves a bare `ar` to Arabic-Indic digits. */
function safariIntl() {
  const native = (tag?: string | string[]) =>
    tag === "ar" || tag === "ar-SA" ? `${tag}-u-nu-arab` : tag;
  return {
    NumberFormat: new Proxy(Intl.NumberFormat, {
      construct: (target, [tag, options]) =>
        new target(native(tag) as string, options),
    }),
    DateTimeFormat: new Proxy(Intl.DateTimeFormat, {
      construct: (target, [tag, options]) =>
        new target(native(tag) as string, options),
    }),
  };
}

describe("pinLatinDigits", () => {
  it("makes a bare Arabic tag use the digits the server rendered", () => {
    const intl = safariIntl();
    expect(new intl.NumberFormat("ar").format(31)).toBe("٣١");
    pinLatinDigits(intl);
    expect(new intl.NumberFormat("ar").format(31)).toBe("31");
    expect(new intl.NumberFormat("ar-SA").format(31)).toBe("31");
    expect(
      new intl.DateTimeFormat("ar", { day: "numeric", timeZone: "UTC" }).format(
        new Date("2026-12-15T00:00:00Z"),
      ),
    ).toBe("15");
  });

  it("leaves explicit choices, other locales and lists alone", () => {
    const intl = safariIntl();
    pinLatinDigits(intl);
    expect(new intl.NumberFormat("ar-u-nu-arab").format(3)).toBe("٣");
    expect(
      new intl.NumberFormat("ar", { numberingSystem: "arab" }).format(3),
    ).toBe("٣");
    expect(new intl.NumberFormat("de").format(1234.5)).toBe("1.234,5");
    expect(new intl.NumberFormat(["de"]).format(1.5)).toBe("1,5");
    expect(new intl.NumberFormat("ar") instanceof Intl.NumberFormat).toBe(true);
  });

  it("changes nothing where Arabic already resolves to Latin digits", () => {
    const intl = {
      NumberFormat: Intl.NumberFormat,
      DateTimeFormat: Intl.DateTimeFormat,
    };
    pinLatinDigits(intl);
    expect(intl.NumberFormat).toBe(Intl.NumberFormat);
    expect(intl.DateTimeFormat).toBe(Intl.DateTimeFormat);
  });
});
