import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { expect, test } from "./support/test";

import {
  expectDone,
  markButton,
  openStep,
  stepHeader,
  stepRow,
} from "./support/roadmap-timeline";

/**
 * Prompt 66: the role roadmap page as a guided timeline. Runs as a guest
 * against a build whose database holds the PrepKit seeds (the backend role
 * page and the Coding Interview University share-alike role page). Nothing
 * is written to the server; guest progress stays in this browser.
 *
 * - T.1 hero: one h1, computed chips, Start → the first step, open and
 *   focused; the role page never shows a checkbox on its path.
 * - T.2 marking a step done announces it once, collapses it, opens and
 *   focuses the next step and survives a reload; Continue follows it.
 * - T.3 deep links: `#step-<n>-<slug>` and the legacy `#roadmap-node-<id>`.
 * - T.4 Expand all / Collapse all; closed bodies stay in the HTML.
 * - T.5 desktop sidebar: sticky, one link per step, aria-current follows
 *   the scroll; the mobile bar and sheet: steps list, focus, close.
 * - T.6 without JavaScript every step body is readable.
 * - T.7 About this roadmap has no repeated heading; the share-alike
 *   notice has its own public section outside any collapsed region.
 * - T.8 /ar mirrors the timeline; axe finds no serious or critical issue
 *   in en and ar; loading the page shifts layout by less than 0.1.
 */
const BACKEND = "/en/roadmaps/backend";
const AR_BACKEND = "/ar/roadmaps/backend";
const SHARE_ALIKE = "/en/roadmaps/software-engineer";
const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];

async function settle(page: Page, path: string) {
  const response = await page.goto(path);
  expect(response?.status()).toBe(200);
  await page.waitForLoadState("networkidle");
  // The provider marks the current step once guest progress is read.
  await expect(page.locator("[data-hero-action]")).toBeVisible({
    timeout: 30_000,
  });
}

async function stepIds(page: Page) {
  return page
    .locator("main [data-timeline-step]")
    .evaluateAll((rows) =>
      rows.map((row) => row.getAttribute("data-timeline-step") ?? ""),
    );
}

async function seriousAxe(page: Page) {
  const result = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
  return result.violations
    .filter((item) => item.impact === "serious" || item.impact === "critical")
    .map(
      (item) =>
        `${item.id}: ${item.nodes.map((n) => n.target.join(" ")).join(", ")}`,
    );
}

test.describe("@prepkit-66 prompt 66 guided roadmap timeline", () => {
  test.setTimeout(120_000);

  test("T.1 hero, chips and Start", async ({ page }) => {
    await settle(page, BACKEND);
    await expect(page.locator("h1")).toHaveCount(1);
    await expect(page.locator("h1")).toHaveText(
      "Backend engineer interview roadmap",
    );
    const ids = await stepIds(page);
    expect(ids).toHaveLength(10);
    const hero = page.locator("[data-roadmap-hero]");
    await expect(hero.locator('[data-chip="steps"]')).toHaveText("10 steps");
    await expect(hero.locator('[data-chip="hours"]')).toHaveText(
      /^About \d+ hours$/,
    );
    await expect(hero.locator('[data-chip="reviewed"] time')).toHaveAttribute(
      "datetime",
      /^\d{4}-\d{2}-\d{2}/,
    );
    await expect(page.locator('main input[type="checkbox"]')).toHaveCount(0);
    const start = page.locator('[data-hero-action="start"]');
    await expect(start).toContainText("Coding round basics");
    await start.click();
    const first = stepHeader(page, ids[0] as string);
    await expect(first).toBeFocused();
    await expect(first).toHaveAttribute("aria-expanded", "true");
    // Numbers and statuses are text, not colour alone.
    await expect(stepRow(page, ids[0] as string)).toHaveAttribute(
      "data-status",
      "current",
    );
    await expect(
      stepRow(page, ids[1] as string).locator("[data-step-status]"),
    ).toHaveText("To do");
  });

  test("T.2 mark done, announce, move on, survive reload", async ({ page }) => {
    await settle(page, BACKEND);
    const ids = await stepIds(page);
    const [first, second] = ids as [string, string];
    await openStep(page, first);
    await markButton(page, first).click();
    const live = page.locator("[data-progress-announcer]");
    await expect(live).toHaveCount(1);
    await expect(live).toHaveText(
      "Coding round basics marked as done. 1 of 10 steps done.",
    );
    await expectDone(page, first);
    await expect(stepHeader(page, first)).toHaveAttribute(
      "aria-expanded",
      "false",
    );
    await expect(stepHeader(page, second)).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    await expect(stepHeader(page, second)).toBeFocused();
    await expect(
      page.getByRole("progressbar", { name: /^1 of 10 steps done/ }),
    ).toBeAttached();

    await page.reload();
    await page.waitForLoadState("networkidle");
    await expectDone(page, first);
    const go = page.locator('[data-hero-action="continue"]');
    await expect(go).toContainText("API design");
    await go.click();
    await expect(stepHeader(page, second)).toBeFocused();

    // Undo: back to "Start", nothing moves.
    await openStep(page, first);
    await markButton(page, first).click();
    await expectDone(page, first, false);
    await expect(stepHeader(page, first)).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    await expect(page.locator('[data-hero-action="start"]')).toBeVisible();
  });

  test("T.3 step anchors and the legacy node anchor open the step", async ({
    page,
  }) => {
    await settle(page, BACKEND);
    const ids = await stepIds(page);
    const third = stepRow(page, ids[2] as string);
    const anchor = await third.getAttribute("id");
    expect(anchor).toMatch(/^step-3-databases-and-sql$/);
    // A fresh document each time: a same-page hash change is not a load.
    await page.goto("about:blank");
    await settle(page, `${BACKEND}#${anchor}`);
    await expect(stepHeader(page, ids[2] as string)).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    await page.goto("about:blank");
    await settle(page, `${BACKEND}#roadmap-node-${ids[4]}`);
    await expect(stepHeader(page, ids[4] as string)).toHaveAttribute(
      "aria-expanded",
      "true",
    );
  });

  test("T.4 expand all, collapse all, closed text stays in the page", async ({
    page,
  }) => {
    await settle(page, BACKEND);
    const ids = await stepIds(page);
    const last = ids.at(-1) as string;
    const body = page.locator(`#step-body-${last}`);
    await expect(body).toHaveAttribute("hidden", /^(until-found)?$/);
    // The closed body's resources are in the DOM for search and find.
    await expect(body.locator("[data-resource-link]").first()).toBeAttached();
    await page.getByRole("button", { name: "Expand all" }).click();
    for (const id of ids)
      await expect(stepHeader(page, id)).toHaveAttribute(
        "aria-expanded",
        "true",
      );
    await page.getByRole("button", { name: "Collapse all" }).click();
    for (const id of ids)
      await expect(stepHeader(page, id)).toHaveAttribute(
        "aria-expanded",
        "false",
      );
  });

  test("T.5 desktop sidebar lists every step and follows the scroll @desktop-only", async ({
    page,
  }) => {
    await settle(page, BACKEND);
    const ids = await stepIds(page);
    const nav = page.locator("[data-roadmap-sidebar] nav");
    await expect(nav).toBeVisible();
    await expect(nav.locator("[data-step-link]")).toHaveCount(ids.length);
    const sidebar = page.locator("[data-roadmap-sidebar]");
    await expect(sidebar).toHaveCSS("position", "sticky");
    await expect(page.locator("[data-mobile-progress]")).toBeHidden();
    await stepRow(page, ids[7] as string).scrollIntoViewIfNeeded();
    await page.mouse.wheel(0, 1);
    await expect(
      nav.locator('[data-step-link][aria-current="location"]'),
    ).toHaveCount(1);
    await expect(
      nav.locator(`[data-step-link="${ids[0]}"]`),
    ).not.toHaveAttribute("aria-current", "location", { timeout: 10_000 });
    await nav.locator(`[data-step-link="${ids[5]}"]`).click();
    await expect(stepHeader(page, ids[5] as string)).toBeFocused();
    await expect(stepHeader(page, ids[5] as string)).toHaveAttribute(
      "aria-expanded",
      "true",
    );
  });

  test("T.5 mobile bar opens the step sheet and jumps to a step @phone-only", async ({
    page,
  }) => {
    await settle(page, BACKEND);
    const ids = await stepIds(page);
    await expect(page.locator("[data-roadmap-sidebar] nav")).toBeHidden();
    await stepRow(page, ids[1] as string).scrollIntoViewIfNeeded();
    const bar = page.locator("[data-mobile-progress]");
    await expect(bar).toBeVisible();
    const open = bar.getByRole("button", { name: "Steps" });
    await open.click();
    const sheet = page.getByRole("dialog", { name: "Steps in this roadmap" });
    await expect(sheet).toBeVisible();
    await expect(sheet.locator("[data-step-link]")).toHaveCount(ids.length);
    await sheet.locator(`[data-step-link="${ids[6]}"]`).click();
    await expect(sheet).toBeHidden();
    await expect(stepHeader(page, ids[6] as string)).toBeFocused();
    await expect(stepHeader(page, ids[6] as string)).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    // Escape closes the sheet and focus returns to the Steps button.
    await open.click();
    await expect(sheet).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(sheet).toBeHidden();
    await expect(open).toBeFocused();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(overflow).toBe(false);
  });

  test("T.7 about has no repeated heading; share-alike stays public", async ({
    page,
  }) => {
    await settle(page, BACKEND);
    const about = page.locator("[data-roadmap-about]");
    const headings = await about
      .locator("h3")
      .evaluateAll((items) => items.map((item) => item.textContent?.trim()));
    expect(new Set(headings).size).toBe(headings.length);
    expect(
      await page
        .locator("main h2")
        .evaluateAll((items) => items.map((item) => item.textContent?.trim())),
    ).toEqual(
      expect.arrayContaining(["Your path", "Your progress", "Related pages"]),
    );

    await settle(page, SHARE_ALIKE);
    const source = page.locator("#source-and-license");
    await expect(source).toBeVisible();
    await expect(source).toContainText("CC BY-SA");
    expect(
      await source.evaluate((element) => element.closest("details") === null),
    ).toBe(true);
  });

  test("T.8 /ar mirrors the timeline and both locales pass axe @a11y", async ({
    page,
  }) => {
    await settle(page, AR_BACKEND);
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    const ids = await stepIds(page);
    const row = stepRow(page, ids[0] as string);
    const circle = await row.locator("[data-step-number]").boundingBox();
    const card = await stepHeader(page, ids[0] as string).boundingBox();
    expect(circle && card).toBeTruthy();
    // RTL: the number sits on the right of its card.
    expect((circle?.x ?? 0) > (card?.x ?? 0)).toBe(true);
    expect(await seriousAxe(page)).toEqual([]);
    await settle(page, BACKEND);
    expect(await seriousAxe(page)).toEqual([]);
  });

  test("T.8 loading the page shifts layout by less than 0.1", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      (window as unknown as { __cls: number }).__cls = 0;
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries() as (PerformanceEntry & {
          value: number;
          hadRecentInput: boolean;
        })[])
          if (!entry.hadRecentInput)
            (window as unknown as { __cls: number }).__cls += entry.value;
      }).observe({ type: "layout-shift", buffered: true });
    });
    await settle(page, BACKEND);
    await page.waitForTimeout(1_000);
    const cls = await page.evaluate(
      () => (window as unknown as { __cls: number }).__cls,
    );
    expect(cls).toBeLessThan(0.1);
  });
});

test.describe("@prepkit-66 prompt 66 timeline without JavaScript", () => {
  test.use({ javaScriptEnabled: false });

  test("T.6 every step body is readable", async ({ page }) => {
    const response = await page.goto(BACKEND);
    expect(response?.status()).toBe(200);
    const bodies = page.locator("main [data-step-body]");
    expect(await bodies.count()).toBe(10);
    for (const body of await bodies.all()) await expect(body).toBeVisible();
  });
});
