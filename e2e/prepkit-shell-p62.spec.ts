import { randomUUID } from "node:crypto";

import { type BrowserContext, type Page, devices } from "@playwright/test";
import { expect, test } from "./support/test";

import {
  isCancelledFetchPageError,
  isCancelledPrefetchConsole,
  isCancelledRequest,
  isUnloadNoise,
  trackUnload,
} from "./support/diagnostics";

/**
 * Prompt 62 Phase 3 shell checks: one locale source of truth (P1-1) and
 * the Light / Dark / System theme (P1-2). Member cases need
 * `E2E_SEED_SECRET`; the theme cases run signed out.
 */

const seedSecret = process.env.E2E_SEED_SECRET;
let ipFixture = 120;

function isolatedIp() {
  ipFixture += 1;
  return { "x-real-ip": `198.51.100.${ipFixture}` };
}

function device(project: string) {
  if (project === "mobile") return devices["iPhone 15"];
  return project === "webkit"
    ? devices["Desktop Safari"]
    : devices["Desktop Chrome"];
}

function watch(page: Page) {
  const errors: string[] = [];
  trackUnload(page);
  page.on("console", (message) => {
    if (message.type() !== "error") return;
    if (isCancelledPrefetchConsole(message.text())) return;
    if (isUnloadNoise(page, message.text())) return;
    errors.push(`console: ${message.text()}`);
  });
  page.on("pageerror", (error) => {
    if (isCancelledFetchPageError(error.message)) return;
    if (isUnloadNoise(page, error.message)) return;
    errors.push(`page: ${error.message}`);
  });
  page.on("requestfailed", (request) => {
    const failure = request.failure()?.errorText ?? "failed";
    if (isCancelledRequest(failure)) return;
    errors.push(`request: ${request.method()} ${request.url()} ${failure}`);
  });
  return errors;
}

async function seedMember(context: BrowserContext) {
  expect(seedSecret, "E2E_SEED_SECRET is required").toBeTruthy();
  const response = await context.request.post("/api/test/seed-session", {
    headers: { "x-e2e-seed-secret": seedSecret! },
    data: {
      email: `p62-shell-${randomUUID()}@example.test`,
      prepkitRole: "user",
    },
  });
  expect(response.ok()).toBe(true);
}

/** The header language trigger (the globe button) in any locale. */
function headerLanguageMenu(page: Page) {
  return page
    .locator("header button[aria-haspopup='menu']")
    .filter({ has: page.locator("svg.lucide-globe") })
    .first();
}

async function localeCookie(context: BrowserContext) {
  return (await context.cookies()).find(
    (cookie) => cookie.name === "NEXT_LOCALE",
  )?.value;
}

// Dev servers compile routes on first use; leave room for that.
test.setTimeout(180_000);

test.describe("@prepkit-p62-shell locale source of truth (P1-1)", () => {
  test("switching the header to Français updates the profile shown in Settings @desktop-only", async ({
    browser,
  }, testInfo) => {
    test.skip(testInfo.project.name === "mobile", "header menu is desktop");
    const context = await browser.newContext({
      ...device(testInfo.project.name),
      locale: "de-DE",
      extraHTTPHeaders: isolatedIp(),
    });
    await seedMember(context);
    const page = await context.newPage();
    const errors = watch(page);

    await page.goto("/en/search?q=graph");
    await page.waitForLoadState("networkidle");
    await headerLanguageMenu(page).click();
    await page.getByRole("menuitem", { name: /Français/ }).click();
    await page.waitForURL(/\/fr\/search\?q=graph$/, { waitUntil: "commit" });
    expect(await localeCookie(context)).toBe("fr");

    await page.goto("/fr/member/settings");
    await expect(page.getByLabel("Langue")).toHaveValue("fr");

    // A bare URL now follows the stored choice, not the browser (de).
    await page.goto("/");
    await expect(page).toHaveURL(/\/fr$/);

    // "Use browser language" clears the profile and the cookie.
    await page.waitForLoadState("networkidle");
    await headerLanguageMenu(page).click();
    await page.locator('[data-locale-choice="browser"]').first().click();
    await page.waitForURL(/\/de(\/|$)/, { waitUntil: "commit" });
    expect(await localeCookie(context)).toBeUndefined();
    await page.goto("/de/member/settings");
    await expect(page.getByLabel("Sprache")).toHaveValue("");

    // Member pages keep language and theme in the header only.
    await expect(
      page.locator("[data-pk-slim-footer] button[aria-haspopup='menu']"),
    ).toHaveCount(0);
    expect(errors).toEqual([]);
    await context.close();
  });
});

test.describe("@prepkit-p62-shell theme (P1-2)", () => {
  test("follows the system scheme, then a stored Light choice, without a flash @desktop-only", async ({
    browser,
  }, testInfo) => {
    test.skip(testInfo.project.name === "mobile", "header menu is desktop");
    const context = await browser.newContext({
      ...device(testInfo.project.name),
      colorScheme: "dark",
      extraHTTPHeaders: isolatedIp(),
    });
    const page = await context.newPage();
    const errors = watch(page);
    const htmlClass = () =>
      page.evaluate(() => document.documentElement.className);

    // No stored choice: System, so dark from the first parsed paint.
    await page.goto("/en", { waitUntil: "domcontentloaded" });
    expect(await htmlClass()).toContain("dark");
    await page.waitForLoadState("networkidle");

    await page
      .getByRole("banner")
      .getByRole("button", { name: "Toggle theme" })
      .click();
    await expect(page.getByRole("menuitemradio")).toHaveText([
      "Light",
      "Dark",
      "System",
    ]);
    await expect(
      page.getByRole("menuitemradio", { name: "System" }),
    ).toHaveAttribute("aria-checked", "true");
    await page.getByRole("menuitemradio", { name: "Light" }).click();
    await expect(page.locator("html")).toHaveClass(/\blight\b/);

    // The stored choice wins over the dark system scheme before hydration.
    await page.reload({ waitUntil: "domcontentloaded" });
    expect(await htmlClass()).not.toContain("dark");

    // Back to System follows the scheme again.
    await page.waitForLoadState("networkidle");
    await page
      .getByRole("banner")
      .getByRole("button", { name: "Toggle theme" })
      .click();
    await page.getByRole("menuitemradio", { name: "System" }).click();
    await expect(page.locator("html")).toHaveClass(/\bdark\b/);
    expect(errors).toEqual([]);
    await context.close();
  });

  test("the mobile drawer is titled Menu and offers account, language and theme @phone-only", async ({
    browser,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "mobile", "drawer is the phone header");
    const context = await browser.newContext({
      ...device(testInfo.project.name),
      extraHTTPHeaders: isolatedIp(),
    });
    const page = await context.newPage();
    await page.goto("/en/roadmaps");
    await page.waitForLoadState("networkidle");
    await page.getByRole("button", { name: "Menu" }).click();
    const drawer = page.getByRole("dialog", { name: "Menu" });
    await expect(drawer).toBeVisible();
    await expect(
      // Exact: the directory group also has "Role roadmaps".
      drawer.getByRole("link", { name: "Roadmaps", exact: true }),
    ).toHaveAttribute("aria-current", "page");
    await expect(drawer.getByRole("link", { name: "Sign in" })).toBeVisible();
    await expect(drawer.getByRole("link", { name: /Français/ })).toBeVisible();
    await expect(drawer.getByRole("radio", { name: "System" })).toBeVisible();
    for (const link of await drawer.getByRole("link").all()) {
      const box = await link.boundingBox();
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
    }
    await context.close();
  });
});
