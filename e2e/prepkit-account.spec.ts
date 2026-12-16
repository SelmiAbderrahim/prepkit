import { randomUUID } from "node:crypto";

import AxeBuilder from "@axe-core/playwright";
import { type BrowserContext, type Page, devices } from "@playwright/test";
import { expect, test } from "./support/test";

import {
  isCancelledFetchPageError,
  isCancelledPrefetchConsole,
  isCancelledRequest,
  isUnloadNoise,
  trackUnload,
} from "./support/diagnostics";

const seedSecret = process.env.E2E_SEED_SECRET;
const databaseUrl = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
let ipFixture = 10;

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

async function settleRenderedPage(page: Page) {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      }),
  );
}

async function axe(page: Page) {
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
  suffix: string,
) {
  expect(
    seedSecret,
    "E2E_SEED_SECRET is required for @prepkit-account",
  ).toBeTruthy();
  expect(
    databaseUrl,
    "TEST_DATABASE_URL or DATABASE_URL is required for @prepkit-account",
  ).toBeTruthy();
  const email = `p38-${locale}-${suffix}-${randomUUID()}@example.test`;
  const response = await context.request.post("/api/test/seed-session", {
    headers: { "x-e2e-seed-secret": seedSecret! },
    data: { email },
  });
  expect(response.ok()).toBe(true);
  const body = (await response.json()) as { user: { id: string } };
  return { email, userId: body.user.id };
}

for (const locale of ["en", "ar"] as const) {
  for (const colorScheme of ["light", "dark"] as const) {
    test(`@prepkit-account @a11y ${locale} ${colorScheme} dashboard settings privacy and noindex`, async ({
      browser,
    }, testInfo) => {
      test.setTimeout(300_000);
      const context = await browser.newContext({
        ...device(testInfo.project.name),
        locale: locale === "ar" ? "ar-SA" : "en-US",
        colorScheme,
        reducedMotion: "reduce",
        acceptDownloads: true,
        extraHTTPHeaders: isolatedIp(),
      });
      const { email } = await seed(
        context,
        locale,
        `${colorScheme}-${testInfo.project.name}`,
      );
      for (const path of [
        "/member",
        "/member/saved",
        "/member/progress",
        "/member/interviews",
        "/member/settings",
        "/member/privacy",
        "/member/support",
      ]) {
        const routePage = await context.newPage();
        const routeErrors = watch(routePage);
        await routePage.goto(`/${locale}${path}`);
        await expect(routePage.locator("html")).toHaveAttribute(
          "dir",
          locale === "ar" ? "rtl" : "ltr",
        );
        await expect(routePage.locator('meta[name="robots"]')).toHaveAttribute(
          "content",
          /noindex.*nofollow/i,
        );
        await expect(
          routePage.getByRole("heading", { level: 1 }),
        ).toBeVisible();
        await settleRenderedPage(routePage);
        expect(routeErrors).toEqual([]);
        await routePage.close();
      }
      const page = await context.newPage();
      const errors = watch(page);
      await page.goto(`/${locale}/member/settings`);
      // Exact: with the prompt 67 features on, an email choice's label also
      // contains "name".
      const name = page.getByRole("textbox", {
        name: locale === "ar" ? "الاسم" : "Name",
        exact: true,
      });
      await name.fill("Prompt 38 member");
      await page
        .getByRole("button", { name: locale === "ar" ? "حفظ" : "Save" })
        .first()
        .click();
      await expect(
        page.getByRole("status").filter({ hasText: /Saved|تم الحفظ/ }),
      ).toBeVisible();
      const newsletter = page.getByRole("checkbox").first();
      await expect(newsletter).not.toBeChecked();
      await newsletter.check();
      await page
        .getByRole("button", { name: locale === "ar" ? "حفظ" : "Save" })
        .last()
        .click();

      await page.goto(`/${locale}/member/privacy`);
      const download = page.waitForEvent("download");
      await page
        .getByRole("button", {
          name: locale === "ar" ? /بياناتي/ : /Download my data/,
        })
        .click();
      expect((await download).suggestedFilename()).toMatch(
        /^prepkit-account-\d{4}-\d{2}-\d{2}\.json$/,
      );
      await page
        .getByRole("button", {
          name: locale === "ar" ? /حذف الحساب/ : "Delete account",
        })
        .click();
      const dialog = page.getByRole("alertdialog");
      await expect(dialog).toBeVisible();
      await expect(
        dialog.getByRole("button", {
          name: locale === "ar" ? "إلغاء" : "Cancel",
        }),
      ).toBeFocused();
      await dialog.getByRole("textbox").fill(email);
      await expect(
        dialog.getByRole("button", {
          name: locale === "ar" ? /حذف نهائي/ : "Delete permanently",
        }),
      ).toBeEnabled();
      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();
      await axe(page);
      await settleRenderedPage(page);
      expect(errors).toEqual([]);
      await context.close();
    });
  }
}
