import { describe, expect, it } from "vitest";

import { locales } from "@/lib/i18n/config";

import { emailStrings, stringsFor } from "./i18n";

describe("email i18n parity", () => {
  it("provides strings for every shipping locale", () => {
    for (const locale of locales) {
      const s = stringsFor(locale);
      expect(s).toBeDefined();
      expect(s.magicLink.subject.length).toBeGreaterThan(0);
      expect(s.common.footerCompany).toBe("PrepKit");
    }
  });

  it("has matching structural shape across all locales", () => {
    const reference = JSON.stringify(structureOf(emailStrings.en));
    for (const locale of locales) {
      expect(JSON.stringify(structureOf(emailStrings[locale]))).toBe(reference);
    }
  });
});

function structureOf(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(structureOf);
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(value).sort()) {
      out[k] = structureOf((value as Record<string, unknown>)[k]);
    }
    return out;
  }
  return typeof value;
}
