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

const sections = [
  "pk-landing-how",
  "pk-landing-try",
  "pk-landing-features",
  "pk-landing-founder",
  "pk-landing-faq",
] as const;

function device(project: string) {
  if (project === "mobile") return devices["iPhone 15"];
  return project === "webkit"
    ? devices["Desktop Safari"]
    : devices["Desktop Chrome"];
}

// Same pixel tolerance as before. The longer timeout only gives a busy host
// time to produce two identical consecutive frames (three browser projects
// run at once during certification).
const SCREENSHOT = {
  animations: "disabled",
  maxDiffPixelRatio: 0.01,
  timeout: 20_000,
} as const;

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
    // A link click cancels whatever the page was still loading: route
    // payloads and speculative route chunks alike.
    if (isCancelledRequest(failure)) return;
    errors.push(`request: ${request.method()} ${request.url()} ${failure}`);
  });
  page.on("response", (response) => {
    if (response.status() >= 400)
      errors.push(`http ${response.status()}: ${response.url()}`);
  });
  return errors;
}

async function installVitals(page: Page) {
  await page.addInitScript(() => {
    const values = { cls: 0 };
    Object.defineProperty(window, "__landingVitals", { value: values });
    if (
      (PerformanceObserver.supportedEntryTypes ?? []).includes("layout-shift")
    ) {
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          const shift = entry as PerformanceEntry & {
            value: number;
            hadRecentInput: boolean;
          };
          if (!shift.hadRecentInput) values.cls += shift.value;
        }
      }).observe({ type: "layout-shift", buffered: true });
    }
  });
}

function trpc(data: unknown) {
  return JSON.stringify([{ result: { data } }]);
}

test("@prepkit-landing directory search, links, newsletter consent, legal placement, and focus work", async ({
  page,
  context,
}) => {
  test.setTimeout(180_000);
  const catalog = JSON.parse(readFileSync("messages/en.json", "utf8")).prepkit;
  const errors = watch(page);
  await installVitals(page);
  await page.route(/\/api\/trpc\/growth\.subscribe.*/, (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: trpc({ status: "check_inbox" }),
    }),
  );
  await page.goto("/en", { waitUntil: "networkidle" });

  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  const search = page.locator("#pk-landing-search-q");
  const instantSearch = page.waitForResponse(
    (response) =>
      response.url().includes("/api/trpc/listings.search") && response.ok(),
  );
  await search.fill("system design");
  await instantSearch;
  await Promise.all([
    page.waitForURL(/\/en\/search\?q=system\+design$/),
    search.press("Enter"),
  ]);
  // Let the results page finish arriving before going back; a late commit
  // of this navigation would otherwise replace the page under the next step.
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.waitForLoadState("networkidle");
  await page.goBack({ waitUntil: "networkidle" });
  await expect(page).toHaveURL(/\/en$/);
  await expect(page.locator("#pk-landing-search-q")).toBeVisible();

  const internalHrefs = await page
    .locator('a[href^="/en"]')
    .evaluateAll((links) => [
      ...new Set(
        links
          .map((link) => link.getAttribute("href"))
          .filter((href): href is string => Boolean(href)),
      ),
    ]);
  expect(internalHrefs.length).toBeGreaterThan(20);
  for (const href of internalHrefs) {
    const response = await context.request.get(href, {
      failOnStatusCode: false,
    });
    expect(response.status(), href).toBeLessThan(400);
  }

  const newsletter = page.locator("#pk-footer-newsletter");
  await newsletter
    .getByLabel(catalog.growth.newsletter.emailLabel)
    .fill("candidate@example.invalid");
  await newsletter
    .getByRole("button", { name: catalog.growth.newsletter.submit })
    .click();
  await expect(
    newsletter.getByText(catalog.growth.newsletter.consentRequired),
  ).toBeVisible();
  await newsletter.getByLabel(catalog.growth.newsletter.consent).check();
  await newsletter
    .getByRole("button", { name: catalog.growth.newsletter.submit })
    .click();
  await expect(
    newsletter.getByRole("heading", {
      name: catalog.growth.newsletter.successTitle,
    }),
  ).toBeVisible();
  await expect(newsletter.locator('a[href="/en/legal/privacy"]')).toBeVisible();
  await expect(page.locator("[data-legal-footer]")).toBeVisible();

  await page.goto("/en", { waitUntil: "networkidle" });
  await page.keyboard.press("Tab");
  await expect(page.locator('a[href="#main-content"]')).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("#main-content")).toBeFocused();
  const focus = await page.locator("#main-content").evaluate((element) => {
    const style = getComputedStyle(element);
    return { width: style.outlineWidth, style: style.outlineStyle };
  });
  expect(focus.style).not.toBe("none");

  await page.evaluate(() => document.fonts.ready);
  // Below-the-fold images (the founder avatar) load lazily; bring each into
  // view so "complete" means loaded, not merely deferred.
  for (const image of await page.locator('img[loading="lazy"]').all()) {
    await image.scrollIntoViewIfNeeded();
    await expect
      .poll(() => image.evaluate((node) => (node as HTMLImageElement).complete))
      .toBe(true);
  }
  const images = await page.locator("img").evaluateAll((nodes) =>
    nodes.map((node) => ({
      width: node.getAttribute("width"),
      height: node.getAttribute("height"),
      complete: (node as HTMLImageElement).complete,
    })),
  );
  expect(
    images.every((image) => image.complete && image.width && image.height),
  ).toBe(true);
  const cls = await page.evaluate(
    () =>
      (window as typeof window & { __landingVitals: { cls: number } })
        .__landingVitals.cls,
  );
  expect(cls).toBeLessThan(0.05);
  expect(errors).toEqual([]);
});

for (const locale of ["en", "ar"] as const) {
  for (const colorScheme of ["light", "dark"] as const) {
    test(`@prepkit-landing @a11y ${locale} ${colorScheme} visual sections, direction, motion, and diagnostics`, async ({
      browser,
    }, testInfo) => {
      test.setTimeout(180_000);
      const context = await browser.newContext({
        ...device(testInfo.project.name),
        locale: locale === "ar" ? "ar-SA" : "en-US",
        colorScheme,
        reducedMotion: "reduce",
      });
      const page = await context.newPage();
      const errors = watch(page);
      await installVitals(page);
      await page.goto(`/${locale}`, { waitUntil: "networkidle" });
      await expect(page.locator("html")).toHaveAttribute(
        "dir",
        locale === "ar" ? "rtl" : "ltr",
      );
      await expect(page.locator("html")).toHaveAttribute(
        "class",
        new RegExp(colorScheme),
      );
      // Reduced motion shows the finished sample report and sheet.
      await expect(page.locator(".pk-how")).toHaveAttribute("data-step", /3|1/);
      await expect(page.locator("#pk-ev-1")).toBeVisible();

      const durations = await page
        .locator("a, button")
        .evaluateAll((nodes) =>
          nodes
            .map((node) => getComputedStyle(node).transitionDuration)
            .filter(
              (value) => value !== "0s" && Number.parseFloat(value) > 0.02,
            ),
        );
      expect(durations).toEqual([]);
      const axe = await new AxeBuilder({ page }).analyze();
      expect(
        axe.violations.filter(
          (violation) =>
            violation.impact === "serious" || violation.impact === "critical",
        ),
      ).toEqual([]);

      // The header is sticky, so a capture of a section taller than the
      // viewport would include it wherever the scroll position happens to
      // put it (it moved by a few pixels between runs on the phone project).
      // Hold it at its place in the document for the captures; it occupies
      // the same space either way, and the shell suites assert the header.
      // Change it only once the page is at the top, where static and
      // sticky are the same place, so the change itself shifts nothing.
      await page.evaluate(() =>
        window.scrollTo({ top: 0, behavior: "instant" }),
      );
      await page.waitForFunction(() => window.scrollY === 0);
      // The phone-width sticky "Start practicing" bar is a fixed overlay
      // that lands on a different part of each tall section depending on
      // scroll position, so hide it for the captures. It takes no layout
      // space, and prepkit-landing-redesign.spec.ts asserts it.
      await page.addStyleTag({
        content:
          "header { position: static !important; } [data-mobile-cta] { display: none !important; }",
      });
      await expect(page.locator("main > section").first()).toHaveScreenshot(
        `hero-${locale}-${colorScheme}.png`,
        SCREENSHOT,
      );
      for (const id of sections) {
        await expect(page.locator(`#${id}`)).toHaveScreenshot(
          `${id}-${locale}-${colorScheme}.png`,
          SCREENSHOT,
        );
      }
      await expect(page.locator("[data-legal-footer]")).toHaveScreenshot(
        `footer-${locale}-${colorScheme}.png`,
        SCREENSHOT,
      );
      const cls = await page.evaluate(
        () =>
          (window as typeof window & { __landingVitals: { cls: number } })
            .__landingVitals.cls,
      );
      expect(cls).toBeLessThan(0.05);
      expect(errors).toEqual([]);
      await context.close();
    });
  }
}
