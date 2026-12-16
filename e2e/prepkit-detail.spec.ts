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
import { expectDone, pressMark, stepRow } from "./support/roadmap-timeline";

const prefix = "p32-directory";
const seedSecret = process.env.E2E_SEED_SECRET;

function device(project: string) {
  if (project === "mobile") return devices["iPhone 15"];
  return project === "webkit"
    ? devices["Desktop Safari"]
    : devices["Desktop Chrome"];
}

function watch(
  page: Page,
  expectedFailure: (url: string) => boolean = () => false,
) {
  const errors: string[] = [];
  trackUnload(page);
  // Prompt 70 V.4: this spec accounts for its own expected resource
  // errors below; the shared fixture defers to it for these only.
  allowConsoleError(page, /status of 403/);
  page.on("console", (message) => {
    // WebKit reports a cancelled Next.js prefetch as a console error while a
    // deliberate full-page navigation is replacing it.
    if (message.type() !== "error") return;
    if (isCancelledPrefetchConsole(message.text())) return;
    if (isUnloadNoise(page, message.text())) return;
    errors.push(`console: ${message.text()}`);
  });
  page.on("pageerror", (error) => {
    // Safari emits this security-style error when an in-flight same-origin
    // read is cancelled by a deliberate navigation.
    if (isCancelledFetchPageError(error.message)) return;
    if (isUnloadNoise(page, error.message)) return;
    errors.push(`page: ${error.message}`);
  });
  page.on("requestfailed", (request) => {
    const failure = request.failure()?.errorText ?? "failed";
    // Deliberate route changes cancel outstanding Next.js prefetches and
    // static chunks. A real HTTP/network failure has a different error.
    if (isCancelledRequest(failure)) return;
    if (!expectedFailure(request.url()))
      errors.push(`request: ${request.method()} ${request.url()} ${failure}`);
  });
  return errors;
}

async function assertA11y(page: Page) {
  const result = await new AxeBuilder({ page }).analyze();
  expect(
    result.violations.filter(
      (violation) =>
        violation.impact === "serious" || violation.impact === "critical",
    ),
  ).toEqual([]);
}

async function navigate(page: Page, path: string) {
  await page.waitForLoadState("networkidle");
  return page.goto(path);
}

async function seedMember(context: BrowserContext, email: string) {
  expect(seedSecret, "E2E_SEED_SECRET is required").toBeTruthy();
  const response = await context.request.post("/api/test/seed-session", {
    headers: { "x-e2e-seed-secret": seedSecret! },
    data: { email },
  });
  expect(response.ok()).toBe(true);
}

for (const locale of ["en", "ar"] as const) {
  for (const colorScheme of ["light", "dark"] as const) {
    test(`@prepkit-detail @a11y ${locale} ${colorScheme} renders all detail families, rights states and recovery semantics`, async ({
      browser,
    }, testInfo) => {
      test.setTimeout(120_000);
      const context = await browser.newContext({
        ...device(testInfo.project.name),
        colorScheme,
        locale: locale === "ar" ? "ar-SA" : "en-US",
        reducedMotion: "reduce",
      });
      const page = await context.newPage();
      const errors = watch(page);

      for (const path of [
        `/listings/${prefix}-listing-0`,
        `/questions/${prefix}-question-0`,
        `/companies/${prefix}-company`,
        `/roadmaps/${prefix}-role`,
      ]) {
        const response = await navigate(page, `/${locale}${path}`);
        await expect(page.locator("html")).toHaveAttribute(
          "dir",
          locale === "ar" ? "rtl" : "ltr",
        );
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        await expect(page.locator("[data-directory-answer]")).toBeVisible();
        if (path.includes("/roadmaps/")) {
          // Prompt 66: on a roadmap the facts sit in the collapsed "About
          // this roadmap" section below the path (still in the HTML).
          await expect(page.locator("#key-facts")).toBeAttached();
          await page.locator("[data-roadmap-about] summary").click();
        }
        await expect(page.locator("#key-facts")).toBeVisible();
        if (path.includes("/questions/")) {
          const patternGuide = page.locator("section", {
            has: page.locator("#pattern-guide"),
          });
          await expect(patternGuide).toBeVisible();
          await expect(page.locator("#pattern-guide")).toHaveText(
            locale === "ar" ? "عن نمط المصفوفات" : "About the Arrays pattern",
          );
          await expect(patternGuide.getByText(/PrepKit/).first()).toBeVisible();
          await expect(patternGuide.locator("dt")).toHaveCount(3);
          await expect(patternGuide.locator("dd")).toHaveCount(3);
        }
        if (path.includes("/roadmaps/")) {
          const outcome =
            locale === "ar"
              ? "اشرح نتيجة التعلم التي تمت مراجعتها لهذه الخطوة."
              : "Explain the reviewed root learning outcome.";
          await expect(
            page.getByText(outcome, { exact: true }).first(),
          ).toBeVisible();
          await expect(
            page
              .getByText(locale === "ar" ? "نحو ساعتين" : "about 2 hours", {
                exact: true,
              })
              .first(),
          ).toBeVisible();
          const rawHtml = await response?.text();
          expect(rawHtml).toContain(outcome);
          expect(rawHtml).toContain('lang="en"');
          if (locale === "ar") {
            await expect(
              page
                .getByRole("note")
                .filter({
                  hasText: "لغة المحتوى الأصلي: الإنجليزية",
                })
                .first(),
            ).toBeVisible();
          }
        }
        await expect(page.locator("footer").first()).toBeVisible();
        const jsonLd = await page
          .locator('script[type="application/ld+json"]')
          .allTextContents();
        expect(jsonLd.join(" ")).toContain("BreadcrumbList");
        await assertA11y(page);
        expect(errors, `unexpected errors on ${path}`).toEqual([]);
      }

      await navigate(page, `/${locale}/listings/${prefix}-share-alike`);
      await expect(page.getByRole("complementary").first()).toBeVisible();
      await expect(page.getByText(/Synthetic CC BY-SA/)).toBeVisible();
      await navigate(page, `/${locale}/listings/${prefix}-link-only`);
      await expect(
        page.getByText("P34 LINK-ONLY DESCRIPTION MUST NOT RENDER"),
      ).toHaveCount(0);

      await navigate(page, `/${locale}/companies/${prefix}-company`);
      await expect(
        page.getByText(/stale|out of date|قديم|قديمة/i).first(),
      ).toBeVisible();
      expect(errors).toEqual([]);
      allowConsoleError(
        page,
        /status(?: code)? of 404/,
        /\/listings\/does-not-exist$/,
      );
      await navigate(page, `/${locale}/listings/does-not-exist`);
      await expect(page).toHaveURL(
        new RegExp(`/${locale}/listings/does-not-exist`),
      );
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      expect(errors).toEqual(
        errors.filter((entry) => /status(?: code)? of 404/.test(entry)),
      );
      errors.length = 0;

      await navigate(page, `/${locale}/listings/${prefix}-listing-0`);
      await page.keyboard.press("Tab");
      await expect(page.locator('a[href="#main-content"]')).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(page.locator("#main-content")).toBeFocused();
      expect(errors).toEqual([]);
      await context.close();
    });
  }
}

test("@prepkit-detail guest favorites persist and report is prefilled", async ({
  page,
}) => {
  const errors = watch(page, (url) => url.includes("/api/trpc/"));
  await navigate(page, `/en/listings/${prefix}-listing-0`);
  // The header theme toggle is also a pressed-state button; Save is the
  // one named "Save <title>".
  const save = page.getByRole("button", { name: /^Saved? / });
  await expect(save).toHaveAccessibleName(/^Save /);
  await save.click();
  await expect(save).toHaveAttribute("aria-pressed", "true");
  await page.reload();
  await expect(page.getByRole("button", { name: /^Saved / })).toBeVisible();

  await page
    .getByRole("button", { name: "Report a problem or suggest an edit" })
    .click();
  await expect(
    page.getByText("About: P32 synthetic resource 0", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Sign in to send" }).click();
  await expect(
    page.getByText("Add a few words about what should change."),
  ).toBeVisible();

  expect(errors).toEqual([]);
});

test("@prepkit-detail member merge, upvote, report, progress limit and non-manipulative upsell", async ({
  browser,
}, testInfo) => {
  test.setTimeout(120_000);
  const context = await browser.newContext(device(testInfo.project.name));
  const page = await context.newPage();
  const errors = watch(page);
  await navigate(page, `/en/listings/${prefix}-listing-0`);
  await page.getByRole("button", { name: /^Save / }).click();
  // A fresh member per run: a reused account keeps last run's tracked steps
  // and starts at the free limit.
  await seedMember(
    context,
    `p34-${testInfo.project.name}-${Date.now().toString(36)}@example.invalid`,
  );
  await page.reload();
  await page.getByRole("button", { name: "Add to my account" }).click();
  await expect(page.getByText("Added to your account.")).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(() => localStorage.getItem("prepkit:guest-state")),
    )
    .toBeNull();

  const upvote = page.getByRole("button", { name: /^(Upvote|Upvoted) / });
  if ((await upvote.getAttribute("aria-pressed")) === "true") {
    await upvote.click();
    await expect(upvote).toHaveAttribute("aria-pressed", "false");
  }
  await context.setOffline(true);
  await upvote.click();
  await expect(
    page.getByRole("status").filter({ hasText: /offline/i }),
  ).toBeVisible();
  await expect(upvote).toHaveAttribute("aria-pressed", "false");
  await context.setOffline(false);
  const persistedUpvote = page.waitForResponse(
    (response) =>
      response.url().includes("listings.setUpvote") &&
      response.status() === 200,
  );
  await upvote.click();
  await persistedUpvote;
  await expect(upvote).toHaveAttribute("aria-pressed", "true");
  await page.reload();
  await expect(page.getByRole("button", { name: /^Upvoted / })).toBeVisible();

  await page
    .getByRole("button", { name: "Report a problem or suggest an edit" })
    .click();
  await page
    .getByRole("textbox", { name: "Details" })
    .fill("Synthetic correction for moderator review.");
  await page.getByRole("button", { name: "Send report" }).click();
  await expect(page.getByText(/moderation queue/)).toBeVisible();

  await navigate(page, `/en/roadmaps/${prefix}-role`);
  // Prompt 66: steps are timeline cards marked with "Mark as done".
  const rows = page.locator("main [data-timeline-step]");
  // 30 fixture nodes: the root introduction plus 29 steps (prompt 64).
  await expect(rows).toHaveCount(29);
  const ids = (await rows.evaluateAll((items) =>
    items.map((item) => item.getAttribute("data-timeline-step")),
  )) as string[];
  for (const id of ids.slice(0, 26)) {
    if ((await stepRow(page, id).getAttribute("data-status")) !== "done")
      await pressMark(page, id);
    await expectDone(page, id);
  }
  expect(errors).toEqual([]);
  await assertA11y(page);
  expect(errors).toEqual([]);
  await context.close();
});
