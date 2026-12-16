import { readFileSync } from "node:fs";

import { createTranslator } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const locales = ["en", "es", "fr", "de", "ar", "ru", "zh", "ja"] as const;
const catalogs = Object.fromEntries(
  locales.map((locale) => [
    locale,
    JSON.parse(readFileSync(`messages/${locale}.json`, "utf8")),
  ]),
);

vi.mock("next-intl/server", () => ({
  getTranslations: async ({
    locale,
    namespace,
  }: {
    locale: (typeof locales)[number];
    namespace: string;
  }) =>
    createTranslator({
      locale,
      messages: catalogs[locale],
      namespace: namespace as never,
    }),
}));

import { LINK_ONLY_LICENSE_ID, LinkOnlyLicense } from "./link-only-license";

describe("link-only license status (prompt 70 P2-7)", () => {
  it.each(locales)(
    "%s: says PrepKit only links, makes no license claim, and links to attribution",
    async (locale) => {
      const html = renderToStaticMarkup(await LinkOnlyLicense({ locale }));
      expect(html).toMatch(/^<details[^>]*data-pk-link-only/);
      expect(html).toContain("<summary");
      expect(html).toContain(`href="/${locale}/legal/attribution"`);
      expect(html).not.toContain("Non-redistributable");
      expect(html).not.toContain("choosealicense.com");
    },
  );

  it("renders a plain link in the one-line compact footer", async () => {
    const html = renderToStaticMarkup(
      await LinkOnlyLicense({ locale: "ar", compact: true }),
    );
    expect(html).toMatch(/^<a [^>]*href="\/ar\/legal\/attribution"/);
    expect(html).not.toContain("<details");
  });

  it("keeps the registry id it stands for", () => {
    expect(LINK_ONLY_LICENSE_ID).toBe("non-redistributable");
    const en = catalogs.en.prepkit.ui.licenseNotice;
    expect(en.linkOnlyExplain).toMatch(/except its title and address/);
    expect(en.linkOnlyExplain).toMatch(/no claim about the work's license/);
  });
});
