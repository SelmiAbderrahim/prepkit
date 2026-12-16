import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { expect, test } from "./support/test";

import { expectDone, pressMark, stepRow } from "./support/roadmap-timeline";

/**
 * Prompt 68: the "Starter path / Full path" toggle on an existing roadmap.
 * Runs as a guest against a build whose database holds the PrepKit seeds
 * and `seed:prepkit roadmap-starter`. Guest progress stays in this browser.
 *
 * - S.1 role page: toggle, hidden non-starter steps, chips and step list
 *   follow, the change is announced, focus stays on the radio; marking a
 *   starter step moves the full-path count by one.
 * - S.2 standalone roadmap page: the same toggle and shared progress.
 * - S.3 a derived roadmap has no badge and no toggle.
 * - S.4 without JavaScript: badges, every step, no toggle.
 * - S.5 /ar mirrors it; axe with the starter path active (`@a11y`).
 */
const ROLE = "/en/roadmaps/backend";
const STANDALONE = "/en/roadmaps/full-stack-interview-prep";
const DERIVED = "/en/roadmaps/software-engineer";
const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];

/** The radios are visually hidden; a reader clicks their label. */
async function choosePath(page: Page, name: string) {
  const radio = page.getByRole("radio", { name });
  await page.locator("label", { has: radio }).click();
  await expect(radio).toBeChecked();
}

async function settle(page: Page, path: string) {
  const response = await page.goto(path);
  expect(response?.status()).toBe(200);
  await page.waitForLoadState("networkidle");
  await expect(page.locator("[data-hero-action]")).toBeVisible({
    timeout: 30_000,
  });
}

const visibleSteps = (page: Page) =>
  page
    .locator("main [data-timeline-step]:not([hidden])")
    .evaluateAll((rows) =>
      rows.map((row) => row.getAttribute("data-timeline-step") ?? ""),
    );

async function checkToggle(page: Page) {
  const all = await visibleSteps(page);
  const starterIds = await page
    .locator("main [data-timeline-step]:has([data-starter-badge])")
    .evaluateAll((rows) =>
      rows.map((row) => row.getAttribute("data-timeline-step") ?? ""),
    );
  expect(starterIds.length).toBeGreaterThanOrEqual(3);
  expect(starterIds.length).toBeLessThan(all.length);
  const steps = page.locator("[data-roadmap-hero] [data-chip='steps']");
  await expect(steps).toHaveText(`${all.length} steps`);
  const starter = page.getByRole("radio", { name: "Starter path" });
  await starter.focus();
  await page.keyboard.press("Space");
  await expect(starter).toBeChecked();
  await expect(starter).toBeFocused();
  expect(await visibleSteps(page)).toEqual(starterIds);
  await expect(steps).toHaveText(`${starterIds.length} steps`);
  await expect(page.locator("[data-progress-announcer]")).toHaveText(
    `Showing the starter path: ${starterIds.length} steps.`,
  );
  await expect(page.locator("[data-starter-hint]")).toBeVisible();
  return { all, starterIds };
}

async function markFirstStarter(
  page: Page,
  all: string[],
  starterIds: string[],
) {
  const first = starterIds[0] as string;
  await pressMark(page, first);
  await expectDone(page, first);
  // The full-path count moved by one.
  await expect(page.locator("[data-progress-count]")).toHaveText(
    `1 of ${all.length} steps`,
  );
  // Back on the full path the same step is done.
  await choosePath(page, "Full path");
  expect(await visibleSteps(page)).toEqual(all);
  await expectDone(page, first);
}

test.describe("@prepkit-68 starter track", () => {
  test.setTimeout(150_000);

  test("S.1 role page toggle with shared progress", async ({ page }) => {
    await settle(page, ROLE);
    const { all, starterIds } = await checkToggle(page);
    await markFirstStarter(page, all, starterIds);
    // No query parameter, no new URL.
    expect(new URL(page.url()).search).toBe("");
  });

  test("S.2 standalone roadmap toggle with shared progress", async ({
    page,
  }) => {
    await settle(page, STANDALONE);
    const { all, starterIds } = await checkToggle(page);
    await markFirstStarter(page, all, starterIds);
  });

  test("S.3 a derived roadmap has no starter track", async ({ page }) => {
    await settle(page, DERIVED);
    await expect(page.locator("[data-starter-badge]")).toHaveCount(0);
    await expect(page.locator("[data-starter-toggle]")).toHaveCount(0);
  });

  test("S.4 without JavaScript the full path renders with its badges", async ({
    browser,
  }) => {
    const context = await browser.newContext({ javaScriptEnabled: false });
    const page = await context.newPage();
    await page.goto(ROLE);
    await expect(page.locator("[data-starter-badge]").first()).toBeVisible();
    await expect(page.locator("[data-starter-toggle]")).toBeHidden();
    const rows = page.locator("main [data-timeline-step]");
    const count = await rows.count();
    for (let index = 0; index < count; index += 1)
      await expect(rows.nth(index)).toBeVisible();
    await context.close();
  });

  test("S.5 @a11y Arabic and axe with the starter path active", async ({
    page,
  }) => {
    await settle(page, "/ar/roadmaps/backend");
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await choosePath(page, "مسار البداية");
    await expect(
      page.locator("main [data-timeline-step][hidden]").first(),
    ).toBeAttached();
    for (const path of ["/ar/roadmaps/backend", ROLE]) {
      if (path === ROLE) {
        await settle(page, ROLE);
        await choosePath(page, "Starter path");
      }
      const result = await new AxeBuilder({ page })
        .withTags(AXE_TAGS)
        .analyze();
      expect(
        result.violations
          .filter((v) => v.impact === "serious" || v.impact === "critical")
          .map((v) => v.id),
      ).toEqual([]);
    }
    expect(await stepRow(page, "missing").count()).toBe(0);
  });
});
