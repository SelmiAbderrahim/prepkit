import { readFileSync } from "node:fs";

import { createTranslator } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

/**
 * Prompt 70 P2-10: the settings email row says how to change the address
 * (a support request) instead of only that it cannot be changed there.
 */
const locales = ["en", "es", "fr", "de", "ar", "ru", "zh", "ja"] as const;

describe("settings email hint (prompt 70 P2-10)", () => {
  it.each(locales)("links the %s hint to the member support form", (locale) => {
    const messages = JSON.parse(
      readFileSync(`messages/${locale}.json`, "utf8"),
    );
    const t = createTranslator({
      locale,
      messages,
      namespace: "prepkit.member.settings",
    });
    const html = renderToStaticMarkup(
      t.rich("emailHint", {
        link: (chunks) => (
          <a href={`/${locale}/member/support/new`}>{chunks}</a>
        ),
      }),
    );
    expect(html).toContain(`href="/${locale}/member/support/new"`);
    expect(html).toMatch(/<a [^>]+>[^<]+<\/a>/);
    if (locale === "en") expect(html).not.toContain("can't be changed here");
  });

  it("renders the link from the settings view source", () => {
    const source = readFileSync(
      "src/components/prepkit/member/settings-view.tsx",
      "utf8",
    );
    expect(source).toMatch(/t\.rich\("emailHint"/);
    expect(source).toContain("/support/new");
  });
});
