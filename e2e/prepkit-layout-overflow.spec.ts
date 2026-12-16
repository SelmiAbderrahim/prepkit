import { mkdirSync } from "node:fs";
import path from "node:path";

import type { Page } from "@playwright/test";
import { expect, test } from "./support/test";

/**
 * Prompt 62 V.2: at 390, 768, 1100, 1280 and 1440 px, in light, dark and
 * Arabic, no page scrolls horizontally and no navigation label is cut off
 * with an ellipsis. With `PREPKIT_SCREENSHOT_DIR` set, every combination is
 * also saved as an after-screenshot.
 *
 * Member routes run as a seeded member.
 */

const WIDTHS = [390, 768, 1100, 1280, 1440] as const;
const VARIANTS = [
  { id: "light", locale: "en", scheme: "light" },
  { id: "dark", locale: "en", scheme: "dark" },
  { id: "ar", locale: "ar", scheme: "light" },
] as const;

const PUBLIC = [
  "/{locale}",
  "/{locale}/search",
  "/{locale}/roadmaps",
  "/{locale}/submit",
  "/{locale}/legal/contact",
  "/{locale}/sitemap",
  "/{locale}/this-route-does-not-exist",
];
const MEMBER = [
  "/{locale}/member",
  "/{locale}/member/saved",
  "/{locale}/member/interviews",
  "/{locale}/member/settings",
  "/{locale}/member/support",
];

const seedSecret = process.env.E2E_SEED_SECRET;
const shotDir = process.env.PREPKIT_SCREENSHOT_DIR;

async function layoutProblems(page: Page) {
  return page.evaluate(() => {
    const problems: string[] = [];
    const root = document.scrollingElement ?? document.documentElement;
    if (root.scrollWidth > root.clientWidth + 1)
      problems.push(
        `horizontal scroll ${root.scrollWidth}>${root.clientWidth}`,
      );
    for (const el of document.querySelectorAll<HTMLElement>(
      "nav a, nav button, footer a, [role=navigation] a",
    )) {
      const style = getComputedStyle(el);
      const clipped =
        style.textOverflow === "ellipsis" &&
        el.scrollWidth > el.clientWidth + 1;
      if (clipped && el.offsetParent !== null)
        problems.push(`ellipsized nav label: ${el.textContent?.trim()}`);
    }
    return problems;
  });
}

function slug(route: string) {
  return (
    route.replace("/{locale}", "").replace(/\W+/g, "-").replace(/^-|-$/g, "") ||
    "home"
  );
}

for (const group of [
  { id: "public", routes: PUBLIC, member: false },
  { id: "member", routes: MEMBER, member: true },
] as const) {
  test(`@prepkit-layout ${group.id} pages never scroll sideways or ellipsize navigation`, async ({
    browser,
  }) => {
    test.setTimeout(900_000);
    const failures: string[] = [];
    for (const variant of VARIANTS) {
      const context = await browser.newContext({
        colorScheme: variant.scheme,
        locale: variant.locale === "ar" ? "ar-SA" : "en-US",
      });
      if (group.member) {
        expect(seedSecret, "E2E_SEED_SECRET is required").toBeTruthy();
        const seed = await context.request.post("/api/test/seed-session", {
          headers: { "x-e2e-seed-secret": seedSecret! },
          data: { email: "prepkit-layout@example.test" },
        });
        expect(seed.ok()).toBe(true);
      }
      const page = await context.newPage();
      for (const width of WIDTHS) {
        await page.setViewportSize({ width, height: 900 });
        for (const route of group.routes) {
          const url = route.replace("{locale}", variant.locale);
          await page.goto(url, { waitUntil: "networkidle" });
          for (const problem of await layoutProblems(page))
            failures.push(`${url} @${width} ${variant.id}: ${problem}`);
          if (shotDir) {
            mkdirSync(shotDir, { recursive: true });
            await page.screenshot({
              path: path.join(
                shotDir,
                `${slug(route)}__${width}__${variant.id}.jpg`,
              ),
              type: "jpeg",
              quality: 60,
              fullPage: true,
            });
          }
        }
      }
      await context.close();
    }
    expect(failures).toEqual([]);
  });
}
