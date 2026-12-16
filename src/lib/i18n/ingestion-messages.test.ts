/** @vitest-environment node */
import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

const locales = ["en", "es", "fr", "de", "ar", "ru", "zh", "ja"] as const;

describe("ingestion attribution catalog contract", () => {
  const catalogs = Object.fromEntries(
    locales.map((locale) => [
      locale,
      JSON.parse(readFileSync(`messages/${locale}.json`, "utf8")),
    ]),
  ) as Record<(typeof locales)[number], Record<string, unknown>>;

  it("uses next-intl-safe keys with identical eight-locale structure", () => {
    const attributionKeys = Object.keys(
      (catalogs.en.prepkit as { attribution: object }).attribution,
    ).sort();
    for (const locale of locales) {
      const attribution = (catalogs[locale].prepkit as { attribution: object })
        .attribution;
      expect(Object.keys(attribution).sort()).toEqual(attributionKeys);
      expect(Object.keys(attribution).every((key) => !key.includes("."))).toBe(
        true,
      );
    }
  });

  it("keeps visible English LTR and Arabic RTL attribution/share-alike messages", () => {
    const english = (
      catalogs.en.prepkit as { attribution: Record<string, string> }
    ).attribution;
    const arabic = (
      catalogs.ar.prepkit as { attribution: Record<string, string> }
    ).attribution;
    expect(english.sourceAndLicense).toBe("Source and license");
    expect(english.shareAlikeNotice).toContain("CC BY-SA 4.0");
    expect(arabic.sourceAndLicense).toMatch(/[\u0600-\u06ff]/);
    expect(arabic.shareAlikeNotice).toContain("CC BY-SA 4.0");
  });
});
