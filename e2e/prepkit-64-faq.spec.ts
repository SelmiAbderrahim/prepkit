import { expect, test } from "./support/test";

/**
 * Prompt 64 P0-2: every FAQ block (home "Questions, answered" and `/faq`)
 * works with JavaScript disabled in all
 * eight locales. Answers are in the server HTML inside native disclosures,
 * open on click without scripts, and the `FAQPage` structured data says
 * exactly what the page shows.
 */
const LOCALES = ["en", "es", "fr", "de", "ar", "ru", "zh", "ja"] as const;
const PAGES = [
  { path: "", block: "#pk-landing-faq" },
  { path: "/faq", block: "main" },
] as const;

test.use({ javaScriptEnabled: false });

for (const locale of LOCALES)
  test(`@prepkit-64 FAQ answers without JavaScript in ${locale}`, async ({
    page,
  }) => {
    test.setTimeout(180_000);
    for (const { path, block } of PAGES) {
      const response = await page.goto(`/${locale}${path}`);
      expect(response?.status(), `${locale}${path}`).toBe(200);
      const items = page.locator(`${block} details[data-faq]`);
      const count = await items.count();
      expect(count, `${locale}${path} FAQ items`).toBeGreaterThanOrEqual(3);

      const graphs = await page
        .locator('script[type="application/ld+json"]')
        .allTextContents();
      const faq = graphs
        .map((text) => JSON.parse(text))
        .find((graph) => graph["@type"] === "FAQPage") as
        | {
            mainEntity: {
              name: string;
              acceptedAnswer: { text: string };
            }[];
          }
        | undefined;
      expect(faq, `${locale}${path} FAQPage`).toBeTruthy();
      expect(faq?.mainEntity).toHaveLength(count);

      for (let index = 0; index < count; index++) {
        const item = items.nth(index);
        const answer = item.locator("summary + *");
        await expect(answer).toBeHidden();
        await item.locator("summary").click();
        await expect(answer).toBeVisible();
        const entry = faq?.mainEntity[index];
        await expect(item.locator("summary h3")).toHaveText(entry?.name ?? "");
        await expect(answer).toHaveText(entry?.acceptedAnswer.text ?? "");
      }
    }
  });
