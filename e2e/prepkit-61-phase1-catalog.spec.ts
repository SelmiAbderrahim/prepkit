import { readFileSync } from "node:fs";

import AxeBuilder from "@axe-core/playwright";
import { type Page, devices } from "@playwright/test";
import { expect, test } from "./support/test";

import {
  isCancelledFetchPageError,
  isCancelledPrefetchConsole,
  isCancelledRequest,
  isUnloadNoise,
  trackUnload,
} from "./support/diagnostics";

/**
 * Prompt 61, Phase 1 on the catalog corpus: repository catalog import plus
 * the reviewed roadmap seed (`pnpm seed:prepkit roadmap-seed`). Run against
 * a runtime built from that database, because listing and roadmap slugs
 * come from build-time data. Checks the index with several derived and
 * original roadmaps, attribution on derived cards, a fallback roadmap page
 * (no role directory page), node resource links, and search by kind.
 */

type Locale = "en" | "ar";
const FALLBACK = "/roadmaps/system-design-fundamentals";
const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];

function catalog(locale: Locale) {
  return JSON.parse(readFileSync(`messages/${locale}.json`, "utf8")).prepkit;
}

function projectDevice(name: string) {
  if (name === "mobile") return devices["iPhone 15"];
  return name === "webkit"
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
  page.on("response", (response) => {
    if (response.status() >= 400)
      errors.push(`response: ${response.status()} ${response.url()}`);
  });
  return errors;
}

async function axe(page: Page, label: string) {
  const result = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
  const blocking = result.violations
    .filter((item) => item.impact === "serious" || item.impact === "critical")
    .map((item) => ({
      id: item.id,
      impact: item.impact,
      nodes: item.nodes.slice(0, 5).map((node) => node.target.join(" ")),
    }));
  test.info().annotations.push({
    type: "axe",
    description: `${label}: ${result.violations.length} violations (${blocking.length} serious/critical)`,
  });
  expect(blocking, `axe ${label}`).toEqual([]);
}

for (const locale of ["en", "ar"] as const) {
  test(`@prepkit-61-p1-catalog ${locale} roadmap index, attribution, fallback page and search kind`, async ({
    browser,
  }, testInfo) => {
    test.setTimeout(180_000);
    const m = catalog(locale);
    const context = await browser.newContext({
      ...projectDevice(testInfo.project.name),
      locale: locale === "ar" ? "ar-SA" : "en-US",
      reducedMotion: "reduce",
    });
    const page = await context.newPage();
    const errors = watch(page);

    const index = await page.goto(`/${locale}/roadmaps`);
    expect(index?.status()).toBe(200);
    const cards = page.locator("main article");
    const count = await cards.count();
    expect(count, "approved roadmaps on the index").toBeGreaterThanOrEqual(8);
    // Every derived card shows its license and a source link next to Save.
    let derived = 0;
    for (let i = 0; i < count; i += 1) {
      const card = cards.nth(i);
      await expect(card.locator("button[aria-pressed]")).toHaveCount(1);
      const text = await card.innerText();
      if (text.includes(m.detail.facts.originValues.derived)) {
        derived += 1;
        await expect(card.locator('a[href^="https://"]').first()).toBeVisible();
      }
    }
    expect(derived, "derived roadmaps with attribution").toBeGreaterThanOrEqual(
      3,
    );
    await axe(page, `${locale} catalog /roadmaps`);

    // Prompt 62 P1-30: opening a roadmap from far down the index lands at
    // the top of the roadmap with its breadcrumb in view.
    const open = cards
      .nth(count - 1)
      .getByRole("heading")
      .getByRole("link");
    await open.scrollIntoViewIfNeeded();
    await page.waitForLoadState("networkidle");
    expect(
      await page.evaluate(() => window.scrollY),
      "the last card sits below the first screen",
    ).toBeGreaterThan(0);
    const target = await open.getAttribute("href");
    await open.click();
    await page.waitForURL((url) => url.pathname === target);
    await expect(
      page.getByRole("navigation", { name: m.roadmaps.breadcrumbs }),
    ).toBeInViewport();
    // Next scrolls the new segment into view, whose box starts a pixel
    // below the document top (seen: scrollY 1), so allow under one line.
    await expect
      .poll(() => page.evaluate(() => window.scrollY), {
        message: "the roadmap opens scrolled to the top",
      })
      .toBeLessThan(10);
    await expect(page.getByRole("heading", { level: 1 })).toBeInViewport();
    await page.waitForLoadState("networkidle");

    // A seeded roadmap without a role directory page renders on its own URL.
    const fallback = await page.goto(`/${locale}${FALLBACK}`);
    expect(fallback?.status()).toBe(200);
    expect(new URL(page.url()).pathname).toBe(`/${locale}${FALLBACK}`);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    // Prompt 66: each step has a "Mark as done" button (in place of the
    // old checkbox), rendered in the HTML even while its card is closed.
    const marks = page.locator("main [data-mark-step]");
    expect(await marks.count()).toBeGreaterThanOrEqual(10);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      "href",
      new RegExp(`/${locale}${FALLBACK}$`),
    );
    // Node resources point at approved pages that exist in this build.
    const resources = await page
      .locator(
        `main a[href^="/${locale}/listings/"], main a[href^="/${locale}/questions/"]`,
      )
      .evaluateAll((links) => [
        ...new Set(links.map((link) => link.getAttribute("href") ?? "")),
      ]);
    expect(resources.length).toBeGreaterThan(0);
    for (const href of resources.slice(0, 12))
      expect((await page.request.get(href)).status(), href).toBe(200);
    await axe(page, `${locale} catalog fallback roadmap`);

    await page.goto(`/${locale}/search?kind=roadmap`);
    const hits = page.locator(`main article a[href^="/${locale}/roadmaps/"]`);
    expect(await hits.count()).toBeGreaterThanOrEqual(8);
    await axe(page, `${locale} catalog /search?kind=roadmap`);
    await page.goto(`/${locale}/search?q=roadmap`);
    await expect(page.locator("#pk-roadmap-matches")).toBeVisible();
    await page.goto(`/${locale}/search?kind=roadmap&q=system%20design`);
    await expect(
      page.locator(`main article a[href="/${locale}${FALLBACK}"]`),
    ).toBeVisible();
    expect(errors).toEqual([]);
    await context.close();
  });
}

const GRIND = "/roadmaps/grind-75-by-topic";

for (const locale of ["en", "ar"] as const) {
  test(`@prepkit-61-p1-catalog ${locale} Grind 75 roadmap shows 75 questions with MIT credit and the modification note`, async ({
    browser,
  }, testInfo) => {
    test.setTimeout(180_000);
    const context = await browser.newContext({
      ...projectDevice(testInfo.project.name),
      locale: locale === "ar" ? "ar-SA" : "en-US",
      reducedMotion: "reduce",
    });
    const page = await context.newPage();
    const errors = watch(page);
    const response = await page.goto(`/${locale}${GRIND}`);
    expect(response?.status()).toBe(200);
    expect(new URL(page.url()).pathname).toBe(`/${locale}${GRIND}`);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      "href",
      new RegExp(`/${locale}${GRIND}$`),
    );
    // 16 topic steps; 75 distinct approved question resources.
    expect(await page.locator("main [data-mark-step]").count()).toBe(16);
    const questions = await page
      .locator(`main a[href^="/${locale}/questions/"]`)
      .evaluateAll((links) => [
        ...new Set(links.map((link) => link.getAttribute("href") ?? "")),
      ]);
    expect(questions).toHaveLength(75);
    for (const href of questions.slice(0, 10))
      expect((await page.request.get(href)).status(), href).toBe(200);
    // Visible credit: author, MIT, pinned source file; plus the change note.
    const main = page.locator("main");
    await expect(main.getByText("Yangshun Tay").first()).toBeVisible();
    await expect(main.getByText("MIT License").first()).toBeVisible();
    await expect(
      main.locator(
        'a[href*="github.com/yangshun/tech-interview-handbook/blob/e1d28e8886c0b6ff3e50da991ce0e895134ddc59/"]',
      ),
    ).not.toHaveCount(0);
    await expect(main).toContainText(
      "PrepKit regrouped the 75 Grind 75 questions by their topic",
    );
    await axe(page, `${locale} Grind 75 roadmap`);
    expect(errors).toEqual([]);
    await context.close();
  });
}
