import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { locales } from "@/lib/i18n/config";
import {
  LEGAL_EFFECTIVE_DATE,
  LEGAL_PAGES,
  LEGAL_VERSION,
  SECURITY_EXPIRES,
  isLegalSlug,
  legalPath,
  legalSlugs,
} from "./legal";

const FORBIDDEN_CLAIMS = [
  /\bguaranteed?\b/i,
  /\bofficial\b/i,
  /\bwe store your (?:api |provider )?key\b/i,
  /\bescrow\b/i,
  /\bnever leaves the browser\b/i,
] as const;

function strings(value: unknown, path = "prepkit.legal"): [string, string][] {
  if (typeof value === "string") return [[path, value]];
  if (Array.isArray(value))
    return value.flatMap((item, index) => strings(item, `${path}.${index}`));
  if (value && typeof value === "object")
    return Object.entries(value).flatMap(([key, item]) =>
      strings(item, `${path}.${key}`),
    );
  return [];
}

describe("versioned PrepKit legal inventory", () => {
  it("keeps one unique path for every categorized legal page", () => {
    expect(legalSlugs).toEqual(Object.keys(LEGAL_PAGES));
    expect(new Set(legalSlugs).size).toBe(legalSlugs.length);
    expect(new Set(legalSlugs.map(legalPath)).size).toBe(legalSlugs.length);
    for (const slug of legalSlugs) {
      expect(isLegalSlug(slug)).toBe(true);
      expect(legalPath(slug)).toBe(`/legal/${slug}`);
      expect(["legal", "trust", "openSource"]).toContain(LEGAL_PAGES[slug]);
    }
    expect(isLegalSlug("terms-and-conditions")).toBe(false);
  });

  it("publishes parseable, ordered effective/version/security dates", () => {
    expect(LEGAL_EFFECTIVE_DATE).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(LEGAL_VERSION).toMatch(
      new RegExp(`^${LEGAL_EFFECTIVE_DATE.replaceAll("-", "-")}\\.\\d+$`),
    );
    expect(Date.parse(SECURITY_EXPIRES)).toBeGreaterThan(
      Date.parse(`${LEGAL_EFFECTIVE_DATE}T00:00:00Z`),
    );
    expect(Date.parse(SECURITY_EXPIRES)).toBeLessThanOrEqual(
      Date.parse(`${LEGAL_EFFECTIVE_DATE}T00:00:00Z`) +
        366 * 24 * 60 * 60 * 1000,
    );
  });

  it.each(locales)(
    "scans every %s legal catalog value for forbidden product claims",
    (locale) => {
      const catalog = JSON.parse(
        readFileSync(`messages/${locale}.json`, "utf8"),
      ) as { prepkit: { legal: unknown } };
      const entries = strings(catalog.prepkit.legal);
      expect(entries.length).toBeGreaterThan(100);
      for (const [key, value] of entries) {
        for (const claim of FORBIDDEN_CLAIMS)
          expect(value, `${locale}:${key} matched ${claim}`).not.toMatch(claim);
      }
    },
  );

  // Analytics was removed from the product, so no live page may still
  // disclose it; the changelog keeps the dated history.
  it.each(locales)(
    "names no removed provider and logs the %s edition",
    (locale) => {
      const catalog = JSON.parse(
        readFileSync(`messages/${locale}.json`, "utf8"),
      ) as {
        prepkit: {
          legal: {
            pages: Record<
              string,
              { sections: { heading: string; body: string }[] }
            >;
          };
        };
      };
      const { pages } = catalog.prepkit.legal;
      for (const [slug, page] of Object.entries(pages)) {
        if (slug === "changelog") continue;
        expect(
          page.sections.map((s) => `${s.heading} ${s.body}`).join(" "),
          slug,
        ).not.toMatch(/Polar|PostHog|Google Analytics|Plausible|\b_ga\b/);
      }
      expect(pages.changelog?.sections[0]?.heading).toContain(LEGAL_VERSION);
      expect(pages.changelog?.sections[0]?.heading).toContain(
        LEGAL_EFFECTIVE_DATE,
      );
    },
  );

  it.each(locales)("keeps every %s policy route complete", (locale) => {
    const catalog = JSON.parse(
      readFileSync(`messages/${locale}.json`, "utf8"),
    ) as {
      prepkit: {
        legal: {
          pages: Record<
            string,
            {
              title?: unknown;
              description?: unknown;
              sections?: unknown;
            }
          >;
        };
      };
    };
    expect(Object.keys(catalog.prepkit.legal.pages).sort()).toEqual(
      [...legalSlugs].sort(),
    );
    for (const slug of legalSlugs) {
      const page = catalog.prepkit.legal.pages[slug];
      expect(page?.title, `${locale}:${slug}:title`).toBeTypeOf("string");
      expect(page?.description, `${locale}:${slug}:description`).toBeTypeOf(
        "string",
      );
      expect(page?.sections, `${locale}:${slug}:sections`).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            heading: expect.any(String),
            body: expect.any(String),
          }),
        ]),
      );
    }
  });
});
