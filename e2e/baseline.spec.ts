import { expect, test } from "./support/test";

import {
  isCancelledFetchPageError,
  isCancelledPrefetchConsole,
  isUnloadNoise,
  trackUnload,
} from "./support/diagnostics";

const localeCases = [
  { locale: "en", lang: "en", direction: "ltr" },
  { locale: "ar", lang: "ar", direction: "rtl" },
] as const;

for (const { locale, lang, direction } of localeCases) {
  test(`@smoke ${locale} locale is SSR HTML with the expected direction`, async ({
    page,
    request,
  }) => {
    const response = await request.get(`/${locale}`);
    expect(response.ok()).toBe(true);
    expect(response.headers()["content-type"]).toContain("text/html");

    const html = await response.text();
    expect(html).toContain(`<html lang="${lang}" dir="${direction}"`);
    expect(html).toContain("<main");

    const pageErrors: string[] = [];
    const consoleErrors: string[] = [];
    page.on("pageerror", (error) => {
      if (
        !isCancelledFetchPageError(error.message) &&
        !isUnloadNoise(page, error.message)
      )
        pageErrors.push(error.message);
    });
    trackUnload(page);
    page.on("console", (message) => {
      if (message.type() !== "error") return;
      if (isCancelledPrefetchConsole(message.text())) return;
      if (isUnloadNoise(page, message.text())) return;
      consoleErrors.push(message.text());
    });

    const navigation = await page.goto(`/${locale}`, {
      waitUntil: "networkidle",
    });
    expect(navigation?.ok()).toBe(true);
    await expect(page.locator("html")).toHaveAttribute("lang", lang);
    await expect(page.locator("html")).toHaveAttribute("dir", direction);
    await expect(page.locator("main")).toHaveCount(1);
    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });
}
