import { createRequire } from "node:module";

import type { BrowserContext, Page } from "@playwright/test";
import { expect, test } from "./support/test";

import {
  isCancelledFetchPageError,
  isCancelledPrefetchConsole,
  isCancelledRequest,
  isUnloadNoise,
  trackUnload,
} from "./support/diagnostics";

const require = createRequire(import.meta.url);
const enMessages: unknown = require("../messages/en.json");

const seedSecret = process.env.E2E_SEED_SECRET;

function catalogLeafKeys(
  value: unknown,
  prefix = "",
  leaves: string[] = [],
): string[] {
  if (typeof value === "string") {
    leaves.push(prefix);
    return leaves;
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) =>
      catalogLeafKeys(item, `${prefix}.${index}`, leaves),
    );
    return leaves;
  }
  if (value && typeof value === "object") {
    for (const [key, child] of Object.entries(value))
      catalogLeafKeys(child, prefix ? `${prefix}.${key}` : key, leaves);
  }
  return leaves;
}

const RAW_MESSAGE_KEYS = catalogLeafKeys(enMessages).filter((key) =>
  key.startsWith("prepkit."),
);

const PUBLIC_ROUTES = [
  "",
  "/browse",
  "/search?q=graph",
  "/sitemap",
  "/categories/algorithms",
  "/types/resource",
  "/best/p32-directory-best",
  "/roadmaps/p32-directory-role",
  "/topics/p32-directory-topic",
  "/companies/p32-directory-company",
  "/languages/p32-directory-language",
  "/listings/p32-directory-listing-0",
  "/questions/p32-directory-question-0",
  "/newsletter",
  "/newsletter/confirm",
  "/newsletter/preferences",
  "/newsletter/unsubscribe",
  "/session-expired",
  "/sign-in",
  "/sign-in/sent",
  "/sign-in/verify?token=invalid",
  "/sign-out",
  "/submit",
  "/submit/status?token=invalid",
  "/legal",
  "/legal/privacy",
  "/legal/terms",
  "/legal/acceptable-use",
  "/legal/cookies",
  "/legal/newsletter",
  "/legal/do-not-sell",
  "/legal/account-data",
  "/legal/contact",
  "/legal/editorial",
  "/legal/ai-policy",
  "/legal/submissions",
  "/legal/trademarks",
  "/legal/accessibility",
  "/legal/security",
  "/legal/sub-processors",
  "/legal/takedown",
  "/legal/sponsorship",
  "/legal/byok",
  "/legal/changelog",
  "/legal/attribution",
  "/legal/open-source",
  "/legal/about",
] as const;

const MEMBER_ROUTES = [
  "/member",
  "/member/saved",
  "/member/progress",
  "/member/interviews",
  "/member/settings",
  "/member/privacy",
  "/member/support",
] as const;

function diagnostics(page: Page) {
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
    const reason = request.failure()?.errorText ?? "failed";
    // A full navigation intentionally cancels speculative Next.js prefetches.
    // Browser cancellation is not a console or application request error;
    // every other failure remains fatal in this smoke suite.
    if (isCancelledRequest(reason)) return;
    errors.push(`request: ${request.method()} ${request.url()} ${reason}`);
  });
  return errors;
}

async function seed(context: BrowserContext, locale: "en" | "ar") {
  expect(
    seedSecret,
    "E2E_SEED_SECRET is required for i18n fixtures",
  ).toBeTruthy();
  const response = await context.request.post("/api/test/seed-session", {
    headers: { "x-e2e-seed-secret": seedSecret! },
    data: {
      email: `prompt52-${locale}-member@example.test`,
    },
  });
  expect(response.ok()).toBe(true);
}

async function assertLocalizedRoute(
  page: Page,
  locale: "en" | "ar",
  route: string,
) {
  const response = await page.goto(`/${locale}${route}`, {
    waitUntil: "load",
  });
  expect(response?.status(), route).toBe(200);
  await expect(page.locator("html")).toHaveAttribute("lang", locale);
  await expect(page.locator("html")).toHaveAttribute(
    "dir",
    locale === "ar" ? "rtl" : "ltr",
  );
  await expect(page.locator("main").first()).toBeVisible();
  const text = await page.locator("body").innerText();
  const leakedMessageKey = RAW_MESSAGE_KEYS.find((key) => text.includes(key));
  expect(leakedMessageKey, `${route}: leaked message key`).toBeUndefined();
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth <=
        document.documentElement.clientWidth,
    ),
    `${route}: horizontal overflow`,
  ).toBe(true);
  // Let the route finish its own loading before the next hard navigation,
  // so most speculative work is done rather than cancelled.
  await page.waitForLoadState("networkidle");
}

for (const locale of ["en", "ar"] as const) {
  test(`@prepkit-i18n ${locale} public routes keep localized chrome and direction`, async ({
    browser,
  }) => {
    test.setTimeout(300_000);
    const context = await browser.newContext({
      locale: locale === "ar" ? "ar-SA" : "en-US",
      reducedMotion: "reduce",
    });
    const page = await context.newPage();
    const errors = diagnostics(page);
    for (const route of PUBLIC_ROUTES)
      await assertLocalizedRoute(page, locale, route);
    await page.goto(`/${locale}/listings/p32-directory-listing-0`);
    await expect(
      page.getByText(
        locale === "ar"
          ? "لغة المحتوى الأصلي: الإنجليزية"
          : "Source content: English",
      ),
    ).toBeVisible();
    expect(errors).toEqual([]);
    await context.close();
  });

  test(`@prepkit-i18n ${locale} member routes keep localized chrome and direction`, async ({
    browser,
  }) => {
    test.setTimeout(300_000);
    const member = await browser.newContext({
      locale: locale === "ar" ? "ar-SA" : "en-US",
      reducedMotion: "reduce",
    });
    await seed(member, locale);
    const memberPage = await member.newPage();
    const memberErrors = diagnostics(memberPage);
    for (const route of MEMBER_ROUTES)
      await assertLocalizedRoute(memberPage, locale, route);
    expect(memberErrors).toEqual([]);
    await member.close();
  });
}
