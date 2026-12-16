import AxeBuilder from "@axe-core/playwright";
import { type BrowserContext, type Page, devices } from "@playwright/test";
import { allowConsoleError, expect, test } from "./support/test";

import {
  isCancelledFetchPageError,
  isCancelledPrefetchConsole,
  isCancelledRequest,
  isUnloadNoise,
  trackUnload,
} from "./support/diagnostics";

const seedSecret = process.env.E2E_SEED_SECRET;

function projectDevice(name: string) {
  if (name === "mobile") return devices["iPhone 15"];
  return name === "webkit"
    ? devices["Desktop Safari"]
    : devices["Desktop Chrome"];
}

const NOT_FOUND_CONSOLE =
  "console: Failed to load resource: the server responded with a status of 404 (Not Found)";

function watchBrowser(page: Page) {
  const errors: string[] = [];
  trackUnload(page);
  // Prompt 70 V.4: this spec accounts for its own expected resource
  // errors below; the shared fixture defers to it for these only.
  allowConsoleError(page, /status of 404/);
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
    const url = request.url();
    // A deliberate full navigation cancels whatever the previous page was
    // still fetching: speculative RSC prefetches and route chunks alike.
    // These are transport cancellations, not failed page resources.
    if (isCancelledRequest(failure)) return;
    errors.push(`request: ${request.method()} ${url} ${failure}`);
  });
  return errors;
}

async function assertA11y(page: Page) {
  const result = await new AxeBuilder({ page }).analyze();
  expect(
    result.violations.filter(
      (item) => item.impact === "serious" || item.impact === "critical",
    ),
  ).toEqual([]);
}

async function seed(
  context: BrowserContext,
  locale: "en" | "ar",
  role: "user" | "moderator" | "admin",
) {
  expect(
    seedSecret,
    "E2E_SEED_SECRET is required for role-shell fixtures",
  ).toBeTruthy();
  const response = await context.request.post("/api/test/seed-session", {
    headers: { "x-e2e-seed-secret": seedSecret! },
    data: {
      email: `prepkit-shell-${locale}-${role}@example.test`,
      prepkitRole: role,
    },
  });
  expect(response.ok()).toBe(true);
}

for (const locale of ["en", "ar"] as const) {
  for (const colorScheme of ["light", "dark"] as const) {
    test(`@prepkit-shells @a11y ${locale} ${colorScheme} public shell, locale continuity, keyboard and semantics`, async ({
      browser,
    }, testInfo) => {
      const context = await browser.newContext({
        ...projectDevice(testInfo.project.name),
        colorScheme,
        locale: locale === "ar" ? "ar-SA" : "en-US",
        reducedMotion: "reduce",
      });
      const page = await context.newPage();
      const errors = watchBrowser(page);
      await page.goto(`/${locale}/search?q=graph&topic=algorithms`);
      await expect(page.locator("html")).toHaveAttribute(
        "dir",
        locale === "ar" ? "rtl" : "ltr",
      );
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
        "content",
        /noindex/i,
      );
      await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
        "href",
        new RegExp(`/${locale}/browse`),
      );
      expect(
        await page.evaluate(
          () =>
            document.documentElement.scrollWidth <=
            document.documentElement.clientWidth,
        ),
      ).toBe(true);

      await page.keyboard.press("Tab");
      await expect(page.locator('a[href="#main-content"]')).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(page.locator("#main-content")).toBeFocused();

      if (testInfo.project.name === "mobile") {
        // Prompt 70: the trigger is a link with the button role.
        const filterTrigger = page.locator("main [data-pk-filter-trigger]");
        await filterTrigger.click();
        const drawer = page.getByRole("dialog");
        await expect(drawer).toBeVisible();
        await expect(drawer.locator(":focus")).toHaveCount(1);
        await page.keyboard.press("Escape");
        await expect(filterTrigger).toBeFocused();
      }

      // The footer carries a second language switcher (legal footer), so
      // drive the one in the header.
      await page
        .locator("header")
        .getByRole("button", {
          name: locale === "ar" ? "تغيير اللغة" : "Change language",
        })
        .click();
      const targetName = locale === "ar" ? "English" : "Deutsch";
      const targetLocale = locale === "ar" ? "en" : "de";
      await page.getByRole("menuitem", { name: targetName }).click();
      await expect(page).toHaveURL(
        new RegExp(`/${targetLocale}/search\\?q=graph&topic=algorithms`),
      );
      await assertA11y(page);
      await page.waitForLoadState("networkidle");
      expect(errors).toEqual([]);
      await context.close();
    });
  }

  test(`@prepkit-shells ${locale} account access preserves anonymous state and rejects unsafe return paths`, async ({
    browser,
  }, testInfo) => {
    const context = await browser.newContext({
      ...projectDevice(testInfo.project.name),
      locale: locale === "ar" ? "ar-SA" : "en-US",
    });
    const page = await context.newPage();
    const errors = watchBrowser(page);
    await page.goto(
      `/${locale}/sign-in?next=${encodeURIComponent(`/${locale}/search?q=graph&topic=algorithms`)}`,
    );
    await page.evaluate(() => {
      localStorage.setItem(
        "prepkit.anon.v1.favoritesDraft",
        JSON.stringify({ savedAt: Date.now(), value: ["fixture"] }),
      );
      localStorage.setItem(
        "prepkit.anon.v1.interviewDraft",
        JSON.stringify({ savedAt: Date.now(), value: { mode: "technical" } }),
      );
    });
    const email = page.getByRole("textbox", {
      name: locale === "ar" ? "البريد الإلكتروني" : "Email",
      exact: true,
    });
    await email.fill("invalid");
    await page
      .getByRole("button", {
        name: locale === "ar" ? /أرسل رابط الدخول/ : /Send magic link/,
      })
      .click();
    await expect(email).toHaveAttribute("aria-invalid", "true");
    await page.waitForLoadState("networkidle");
    await page.goto(
      `/${locale}/sign-in/verify?token=bad&next=https://evil.invalid`,
    );
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    expect(
      await page.evaluate(() =>
        localStorage.getItem("prepkit.anon.v1.favoritesDraft"),
      ),
    ).toContain("fixture");
    expect(
      await page.evaluate(() =>
        localStorage.getItem("prepkit.anon.v1.interviewDraft"),
      ),
    ).toContain("technical");
    await assertA11y(page);
    await page.waitForLoadState("networkidle");
    expect(errors).toEqual([]);
    await context.close();
  });

  test(`@prepkit-shells ${locale} every role gets the member shell and no console`, async ({
    browser,
  }, testInfo) => {
    // Three roles, several pages and an axe scan each.
    test.setTimeout(120_000);
    for (const role of ["user", "moderator", "admin"] as const) {
      const context = await browser.newContext({
        ...projectDevice(testInfo.project.name),
        locale: locale === "ar" ? "ar-SA" : "en-US",
      });
      await seed(context, locale, role);
      const page = await context.newPage();
      const errors = watchBrowser(page);
      await page.goto(`/${locale}/member`);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
        "content",
        /noindex.*nofollow/i,
      );
      await expect(page).toHaveURL(new RegExp(`/${locale}/member$`));
      await assertA11y(page);
      await page.waitForLoadState("networkidle");
      // There is no staff console: its old address is a plain 404, and the
      // browser logs exactly one console error for that document response.
      const gone = await page.goto(`/${locale}/console`);
      expect(gone?.status()).toBe(404);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await expect(page.locator('meta[name="robots"]').last()).toHaveAttribute(
        "content",
        /noindex/i,
      );
      await page.waitForLoadState("networkidle");
      expect(errors).toEqual([NOT_FOUND_CONSOLE]);
      await context.close();
    }
  });
}
