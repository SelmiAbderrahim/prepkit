import AxeBuilder from "@axe-core/playwright";
import { type Page, devices } from "@playwright/test";
import { JSDOM } from "jsdom";
import { expect, test } from "./support/test";

import {
  isCancelledFetchPageError,
  isCancelledPrefetchConsole,
  isCancelledRequest,
  isUnloadNoise,
  trackUnload,
} from "./support/diagnostics";

const prefix = "p32-directory";
const families = [
  ["best", `${prefix}-best`],
  ["roadmaps", `${prefix}-role`],
  ["topics", `${prefix}-topic`],
  ["companies", `${prefix}-company`],
  ["languages", `${prefix}-language`],
] as const;
const locales = ["en", "es", "fr", "de", "ar", "ru", "zh", "ja"] as const;
const hreflang = [
  "en",
  "es",
  "fr",
  "de",
  "ar",
  "ru",
  "zh-Hans",
  "ja",
  "x-default",
] as const;

function projectDevice(name: string) {
  if (name === "mobile") return devices["iPhone 15"];
  return name === "webkit"
    ? devices["Desktop Safari"]
    : devices["Desktop Chrome"];
}

function watchBrowser(page: Page) {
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
    const url = request.url();
    // A navigation cancels whatever the page was still loading: route
    // payloads and speculative route chunks alike.
    if (isCancelledRequest(failure)) return;
    errors.push(`request: ${request.method()} ${url} ${failure}`);
  });
  return errors;
}

async function installVitals(page: Page) {
  await page.addInitScript(() => {
    const values = { cls: 0, lcp: 0, tbt: 0 };
    Object.defineProperty(window, "__prepkitVitals", { value: values });
    const supported = PerformanceObserver.supportedEntryTypes ?? [];
    if (supported.includes("largest-contentful-paint"))
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) values.lcp = entry.startTime;
      }).observe({ type: "largest-contentful-paint", buffered: true });
    if (supported.includes("layout-shift"))
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          const shift = entry as PerformanceEntry & {
            value: number;
            hadRecentInput: boolean;
          };
          if (!shift.hadRecentInput) values.cls += shift.value;
        }
      }).observe({ type: "layout-shift", buffered: true });
    if (supported.includes("longtask"))
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries())
          values.tbt += Math.max(0, entry.duration - 50);
      }).observe({ type: "longtask", buffered: true });
  });
}

async function assertBudgets(page: Page) {
  await page.waitForLoadState("networkidle");
  const values = await page.evaluate(
    () =>
      (
        window as typeof window & {
          __prepkitVitals: { cls: number; lcp: number; tbt: number };
        }
      ).__prepkitVitals,
  );
  expect(values).toEqual({
    cls: expect.any(Number),
    lcp: expect.any(Number),
    tbt: expect.any(Number),
  });
  if (process.env.PREPKIT_LIGHTHOUSE_CERTIFICATION === "1") {
    expect(values.lcp).toBeLessThan(2_500);
    expect(values.cls).toBeLessThan(0.1);
    expect(values.tbt).toBeLessThan(200);
  }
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

for (const locale of ["en", "ar"] as const) {
  for (const colorScheme of ["light", "dark"] as const) {
    test(`@prepkit-directory @a11y ${locale} ${colorScheme} browse, instant search, facets and five SSG families`, async ({
      browser,
    }, testInfo) => {
      test.setTimeout(120_000);
      const context = await browser.newContext({
        ...projectDevice(testInfo.project.name),
        colorScheme,
        locale: locale === "ar" ? "ar-SA" : "en-US",
        reducedMotion: "reduce",
      });
      const page = await context.newPage();
      const errors = watchBrowser(page);
      await installVitals(page);

      await navigate(page, `/${locale}/browse`);
      await expect(page.locator("html")).toHaveAttribute(
        "dir",
        locale === "ar" ? "rtl" : "ltr",
      );
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await page.keyboard.press("Tab");
      await expect(page.locator('a[href="#main-content"]')).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(page.locator("#main-content")).toBeFocused();

      const search = page
        .locator('main form[role="search"] input[name="q"]')
        .first();
      await search.fill("P32");
      await expect(
        page.getByRole("region").filter({ has: page.getByText(/P32/) }),
      ).toBeVisible();
      const sponsored = page.getByRole("option", {
        name: /P32 synthetic resource 0/,
      });
      await expect(sponsored).toHaveAttribute(
        "rel",
        "sponsored noopener noreferrer",
      );
      await expect(
        page.getByText(/Synthetic paid placement/).first(),
      ).toBeVisible();

      await navigate(page, `/${locale}/search?q=P32&topic=algorithms`);
      await expect(page).toHaveURL(/q=P32&topic=algorithms/);
      await expect(page.getByRole("heading", { level: 1 })).toContainText(
        "P32",
      );
      await expect(page.getByRole("article").first()).toBeVisible();
      await assertA11y(page);

      for (const [route, slug] of families) {
        await navigate(page, `/${locale}/${route}/${slug}`);
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        await expect(page.locator("[data-directory-answer]")).toBeVisible();
        await expect(page.getByRole("navigation").first()).toBeVisible();
        const json = await page
          .locator('script[type="application/ld+json"]')
          .allTextContents();
        expect(json.join(" ")).toContain("FAQPage");
        expect(json.join(" ")).toContain("ItemList");
        expect(json.join(" ")).toContain("BreadcrumbList");
        expect(await page.locator("footer").count()).toBeGreaterThan(0);
        await assertBudgets(page);
      }

      await navigate(page, `/${locale}/companies/${prefix}-company`);
      await expect(page.getByRole("complementary").first()).toBeVisible();
      await expect(
        page.getByText(/Confirm current instructions/).first(),
      ).toBeVisible();
      await assertA11y(page);
      await page.waitForLoadState("networkidle");
      expect(errors).toEqual([]);
      await context.close();
    });
  }
}

test("@prepkit-directory robots and llms discovery responses", async ({
  request,
}) => {
  const robots = await request.get("/robots.txt");
  expect(robots.ok()).toBe(true);
  const robotsText = await robots.text();
  for (const crawler of [
    "GPTBot",
    "OAI-SearchBot",
    "ClaudeBot",
    "PerplexityBot",
    "Google-Extended",
  ])
    expect(robotsText).toContain(crawler);
  expect(robotsText).toContain("Disallow: /*/member");

  const llms = await request.get("/llms.txt");
  expect(llms.ok()).toBe(true);
  expect(llms.headers()["content-type"]).toContain("text/plain");
  const llmsText = await llms.text();
  expect(llmsText).toContain("# PrepKit");
  expect(llmsText).toContain(`${prefix}-best`);
  expect(llmsText).toContain("LINK_ONLY");
});

test("@prepkit-directory all eight locales expose an indexable hub and approved SSR page", async ({
  page,
  request,
  baseURL,
}) => {
  test.setTimeout(180_000);
  for (const locale of locales) {
    const direction = locale === "ar" ? "rtl" : "ltr";
    const hubResponse = await page.goto(`/${locale}/best`, {
      waitUntil: "domcontentloaded",
    });
    expect(hubResponse?.status(), `${locale} hub`).toBe(200);
    await expect(page.locator("html")).toHaveAttribute("dir", direction);
    await expect(
      page.locator(`a[href="/${locale}/best/${prefix}-best"]`),
    ).toBeVisible();

    const path = `/${locale}/best/${prefix}-best`;
    const response = await request.get(path, { maxRedirects: 0 });
    expect(response.status(), `${locale} page`).toBe(200);
    const html = await response.text();
    const dom = new JSDOM(html);
    const document = dom.window.document;
    expect(document.documentElement.dir).toBe(direction);
    expect(
      document.querySelector("[data-directory-answer]")?.textContent,
    ).toContain("P32 best answer 0");
    expect(
      document.querySelector(
        `a[href="/${locale}/listings/${prefix}-listing-0"]`,
      ),
    ).not.toBeNull();
    expect(
      document.head
        .querySelector('meta[name="robots"]')
        ?.getAttribute("content") ?? "",
    ).not.toMatch(/noindex/i);
    expect(
      document.head
        .querySelector('link[rel="canonical"]')
        ?.getAttribute("href"),
    ).toBe(`${baseURL}${path}`);
    const alternates = new Map(
      [
        ...document.head.querySelectorAll('link[rel="alternate"][hreflang]'),
      ].map((node) => [
        node.getAttribute("hreflang"),
        node.getAttribute("href"),
      ]),
    );
    expect([...alternates.keys()].sort()).toEqual([...hreflang].sort());
    expect(alternates.get("x-default")).toBe(
      `${baseURL}/en/best/${prefix}-best`,
    );
    dom.window.close();
  }

  const guarded = await request.get(`/en/best/${prefix}-thin`, {
    maxRedirects: 0,
  });
  expect(guarded.status()).toBe(404);
  const directorySitemap = await request.get("/directory-sitemap.xml");
  const directoryXml = await directorySitemap.text();
  expect(directoryXml).toContain(`${prefix}-best`);
  expect(directoryXml).not.toContain(`${prefix}-thin`);
});
