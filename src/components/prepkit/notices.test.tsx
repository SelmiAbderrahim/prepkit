import { readFileSync } from "node:fs";

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { localeConfigs, locales } from "@/lib/seo/site";

vi.mock("next-intl/server", () => ({
  getTranslations:
    async ({ locale }: { locale: string }) =>
    (key: string, values?: Record<string, unknown>) =>
      `${locale}:${key}${values?.date ? `:${values.date}` : ""}`,
}));
vi.mock("./legal/links", () => ({
  LegalLinks: ({ locale }: { locale: string }) => (
    <nav data-legal-links={locale}>legal links</nav>
  ),
}));

import { AiPolicyNotice } from "./notices";

describe("company AI-policy public warning", () => {
  it("keeps the recruiter-confirmation caveat in all eight catalogs", () => {
    for (const locale of locales) {
      const catalog = JSON.parse(
        readFileSync(`messages/${locale}.json`, "utf8"),
      );
      expect(
        catalog.prepkit.companies.policy.confirmWithRecruiter,
        locale,
      ).toEqual(expect.any(String));
      expect(
        catalog.prepkit.companies.policy.confirmWithRecruiter.trim().length,
        locale,
      ).toBeGreaterThan(20);
    }
  });

  it.each(["en", "ar"] as const)(
    "renders the public caveat for the %s direction fixture without an access gate",
    async (locale) => {
      const notice = await AiPolicyNotice({
        locale,
        status: "unknown",
        verification: "unverified",
        sourceUrl: "https://example.invalid/policy",
        sourceDate: "2026-10-01",
        lastChecked: "2026-10-05",
        stale: true,
      });
      const html = renderToStaticMarkup(
        <main lang={localeConfigs[locale].tag} dir={localeConfigs[locale].dir}>
          {notice}
        </main>,
      );
      expect(html).toContain(`dir="${locale === "ar" ? "rtl" : "ltr"}"`);
      expect(html).toContain(`${locale}:companies.policy.confirmWithRecruiter`);
      expect(html).toContain(`${locale}:companies.policy.stale`);
      expect(html).toContain("https://example.invalid/policy");
      expect(html).not.toMatch(/paywall|entitlement|sign.?in/i);
    },
  );
});
