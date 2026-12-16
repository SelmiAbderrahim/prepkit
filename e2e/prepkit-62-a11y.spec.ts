import AxeBuilder from "@axe-core/playwright";
import { type Browser, type Page, devices } from "@playwright/test";
import { allowConsoleError, expect, test } from "./support/test";

import {
  isCancelledFetchPageError,
  isCancelledPrefetchConsole,
  isCancelledRequest,
  isUnloadNoise,
  trackUnload,
} from "./support/diagnostics";

/**
 * Prompt 62 V.3: axe on the routes and states prompt 62 added or changed
 * that the prompt 54 route sweep (`prepkit-a11y-hardening.spec.ts`) does not
 * reach: the FAQ and index pages, the 404 page, the member overview,
 * settings and member support. English LTR
 * and Arabic RTL, light and dark. Zero serious or critical violations.
 *
 * Needs `E2E_SEED_SECRET` (seeded sessions through the test-only route).
 */

type Locale = "en" | "ar";

const seedSecret = process.env.E2E_SEED_SECRET;

const PUBLIC_ROUTES = [
  { path: "/faq", status: 200 },
  { path: "/topics", status: 200 },
  { path: "/languages", status: 200 },
  { path: "/best", status: 200 },
  { path: "/legal/contact", status: 200 },
  { path: "/legal/about", status: 200 },
  { path: "/this-route-does-not-exist", status: 404 },
] as const;

const MEMBER_ROUTES = ["/member", "/member/support", "/member/settings"];

function projectDevice(name: string) {
  if (name === "mobile") return devices["iPhone 15"];
  return name === "webkit"
    ? devices["Desktop Safari"]
    : devices["Desktop Chrome"];
}

let ip = 0;
function clientHeaders() {
  ip += 1;
  return { "x-real-ip": `198.51.100.${(ip % 200) + 40}` };
}

function diagnostics(page: Page) {
  const failures: string[] = [];
  trackUnload(page);
  // Prompt 70 V.4: this spec accounts for its own expected resource
  // errors below; the shared fixture defers to it for these only.
  allowConsoleError(page, /status of 404/);
  page.on("console", (message) => {
    if (message.type() !== "error") return;
    if (isCancelledPrefetchConsole(message.text())) return;
    if (isUnloadNoise(page, message.text())) return;
    // The 404 document itself is logged as a failed resource load.
    if (/status of 404/.test(message.text())) return;
    failures.push(`console: ${message.text()}`);
  });
  page.on("pageerror", (error) => {
    if (isCancelledFetchPageError(error.message)) return;
    if (isUnloadNoise(page, error.message)) return;
    failures.push(`page: ${error.message}`);
  });
  page.on("requestfailed", (request) => {
    const reason = request.failure()?.errorText ?? "failed";
    if (isCancelledRequest(reason)) return;
    failures.push(`request: ${request.method()} ${request.url()} ${reason}`);
  });
  return failures;
}

async function assertAxe(page: Page, label: string) {
  const result = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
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

async function audit(
  browser: Browser,
  projectName: string,
  locale: Locale,
  colorScheme: "light" | "dark",
  routes: readonly { path: string; status: number }[],
  member: boolean,
) {
  const context = await browser.newContext({
    ...projectDevice(projectName),
    extraHTTPHeaders: clientHeaders(),
    locale: locale === "ar" ? "ar-SA" : "en-US",
    colorScheme,
    reducedMotion: "reduce",
  });
  context.setDefaultNavigationTimeout(90_000);
  if (member) {
    expect(seedSecret, "E2E_SEED_SECRET is required").toBeTruthy();
    const seed = await context.request.post("/api/test/seed-session", {
      headers: { "x-e2e-seed-secret": seedSecret as string },
      data: {
        email: `p62-a11y-${locale}-${colorScheme}-${projectName}@example.test`,
      },
    });
    expect(seed.ok()).toBe(true);
  }
  const page = await context.newPage();
  const failures = diagnostics(page);
  for (const route of routes) {
    const path = `/${locale}${route.path}`;
    const response = await page.goto(path);
    expect(response?.status(), path).toBe(route.status);
    await page.waitForLoadState("networkidle");
    await expect(page.locator("html"), path).toHaveAttribute(
      "dir",
      locale === "ar" ? "rtl" : "ltr",
    );
    await expect(page.locator("html"), path).toHaveClass(
      new RegExp(colorScheme),
    );
    await expect(page.getByRole("heading", { level: 1 }), path).toBeVisible();
    await assertAxe(page, `${path} ${colorScheme}${member ? " member" : ""}`);
    expect(failures, path).toEqual([]);
  }
  await context.close();
}

const at200 = (paths: readonly string[]) =>
  paths.map((path) => ({ path, status: 200 }));

for (const locale of ["en", "ar"] as const) {
  for (const colorScheme of ["light", "dark"] as const) {
    test(`@prepkit-62-a11y @a11y ${locale} ${colorScheme} prompt 62 public and member routes`, async ({
      browser,
    }, testInfo) => {
      test.setTimeout(600_000);
      const project = testInfo.project.name;
      await audit(browser, project, locale, colorScheme, PUBLIC_ROUTES, false);
      await audit(
        browser,
        project,
        locale,
        colorScheme,
        at200(MEMBER_ROUTES),
        true,
      );
    });
  }
}
