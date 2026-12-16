import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { expect, test } from "./support/test";

/**
 * Prompt 68: `/roadmaps/start`, the path picker. Runs as a guest against a
 * build whose database holds the PrepKit seeds (role pages, the original
 * roadmaps and their starter tracks). Nothing is written anywhere.
 *
 * - P.1 without JavaScript: the form submits, the server suggests the
 *   backend roadmap with its starter path and an estimate, and links the
 *   canonical role page.
 * - P.2 invalid answers render the form with an error summary.
 * - P.3 with JavaScript the same answers give the same suggestion.
 * - P.4 /ar renders RTL; axe finds no serious or critical issue on the
 *   empty form and on a result (`@a11y`).
 */
const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];

async function answer(page: Page) {
  await page.locator('input[name="role"][value="backend-engineer"]').check();
  await page.locator('input[name="experience"][value="new"]').check();
  await page.locator('input[name="hours"][value="6"]').check();
  await page.locator('input[name="focus"][value="role-skills"]').check();
  await page.locator("[data-path-form] button[type=submit]").click();
}

async function expectBackendResult(page: Page) {
  await expect(page).toHaveURL(
    /\/en\/roadmaps\/start\?role=backend-engineer&experience=new&hours=6&focus=role-skills$/,
  );
  const primary = page.locator("[data-path-primary]");
  await expect(primary).toHaveAttribute(
    "data-path-suggestion",
    "backend-interview-prep",
  );
  await expect(primary.locator("[data-path-steps]")).toHaveText(
    /^Starter path: \d+ steps$/,
  );
  await expect(primary.locator("[data-path-estimate]")).toHaveText(
    /^About \d+ weeks? at 6 hours a week, from PrepKit's estimate of \d+ hours of study\.$/,
  );
  await expect(
    primary.getByRole("link", { name: /Open the roadmap/ }),
  ).toHaveAttribute("href", "/en/roadmaps/backend");
  await expect(page.locator("[data-path-honest]")).toContainText(
    "not a promise of any interview or job outcome",
  );
}

async function serious(page: Page) {
  const result = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
  return result.violations
    .filter((item) => item.impact === "serious" || item.impact === "critical")
    .map((item) => `${item.id}: ${item.nodes.map((n) => n.target).join(", ")}`);
}

test.describe("@prepkit-68 path picker", () => {
  test.setTimeout(120_000);

  test("P.1 works without JavaScript", async ({ browser }) => {
    const context = await browser.newContext({ javaScriptEnabled: false });
    const page = await context.newPage();
    const response = await page.goto("/en/roadmaps/start");
    expect(response?.status()).toBe(200);
    await expect(page.locator("h1")).toHaveText("Find a roadmap to start with");
    await expect(page.locator("[data-path-result]")).toHaveCount(0);
    await answer(page);
    await expectBackendResult(page);
    // The page with answers is noindex, with the canonical on the bare page.
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
      "content",
      /noindex/,
    );
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      "href",
      /\/en\/roadmaps\/start$/,
    );
    await context.close();
  });

  test("P.2 invalid answers show an error summary", async ({ page }) => {
    await page.goto("/en/roadmaps/start?role=astronaut&experience=new");
    const summary = page.locator("[data-path-errors]");
    await expect(summary).toBeVisible();
    await expect(summary.getByRole("link")).toHaveCount(3);
    await expect(page.locator("[data-path-result]")).toHaveCount(0);
    await expect(page.locator("body")).not.toContainText("astronaut");
  });

  test("P.3 gives the same suggestion with JavaScript", async ({ page }) => {
    await page.goto("/en/roadmaps/start");
    await page.waitForLoadState("networkidle");
    await answer(page);
    await expectBackendResult(page);
  });

  test("P.4 @a11y Arabic RTL and axe on the form and a result", async ({
    page,
  }) => {
    const response = await page.goto("/ar/roadmaps/start");
    expect(response?.status()).toBe(200);
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(page.locator("h1")).toHaveText("اعثر على خريطة طريق تبدأ بها");
    expect(await serious(page)).toEqual([]);
    await page.goto(
      "/ar/roadmaps/start?role=backend-engineer&experience=new&hours=6&focus=role-skills",
    );
    await expect(page.locator("[data-path-primary]")).toBeVisible();
    await expect(page.locator("[data-path-primary] h3")).toHaveAttribute(
      "lang",
      "en",
    );
    expect(await serious(page)).toEqual([]);
    await page.goto("/en/roadmaps/start");
    expect(await serious(page)).toEqual([]);
  });
});
