import { expect, test } from "./support/test";

/**
 * Prompt 64 P1-5 (and V.5): a page prints each full license text at most
 * once. Cards name their license and author and link to the page's
 * "Licenses used on this page" section, which holds every distinct text
 * once, collapsed. Every link must land on a section that exists.
 */
const PAGES = ["/en/topics/trees", "/en/roadmaps/software-engineer", "/ja"];
const LICENSE_OPENINGS = [
  "Permission is hereby granted, free of charge",
  "Licensed under the Apache License, Version 2.0",
  "is licensed under the Creative Commons Attribution-ShareAlike",
];

for (const path of PAGES) {
  test(`${path} prints each license text once`, async ({ page }) => {
    const response = await page.goto(path);
    expect(response?.status()).toBe(200);
    const html = (await response?.text()) ?? "";
    const visible = html.replace(/<script[\s\S]*?<\/script>/g, "");
    for (const opening of LICENSE_OPENINGS)
      expect(
        visible.split(opening).length - 1,
        `${opening} on ${path}`,
      ).toBeLessThanOrEqual(1);

    const section = page.locator("[data-page-licenses]");
    await expect(section).toHaveCount(1);
    const ids = await section
      .locator("details[id^='license-text-']")
      .evaluateAll((items) => items.map((item) => item.id));
    expect(ids.length).toBeGreaterThan(0);
    expect(new Set(ids).size).toBe(ids.length);
    const links = await page
      .locator("[data-license-text-link]")
      .evaluateAll((items) =>
        items.map((item) => item.getAttribute("href")?.slice(1) ?? ""),
      );
    expect(links.length).toBeGreaterThan(0);
    for (const id of links) expect(ids).toContain(id);
  });
}
