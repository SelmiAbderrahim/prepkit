import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";

import AxeBuilder from "@axe-core/playwright";
import {
  type Browser,
  type BrowserContext,
  type Page,
  devices,
} from "@playwright/test";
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
let fixtureIp = 100;

const PUBLIC_ROUTES = [
  "",
  "/browse",
  "/search?q=graph",
  "/search?q=zzzz-no-match",
  "/sitemap",
  "/categories/algorithms",
  "/types/resource",
  "/best/p32-directory-best",
  "/roadmaps",
  "/roadmaps/p32-directory-role",
  // Prompt 68: the path picker and the flashcards page.
  "/roadmaps/start",
  "/questions/practice/flashcards",
  "/questions",
  "/companies",
  "/companies/ai-policies",
  "/topics/p32-directory-topic",
  "/companies/p32-directory-company",
  "/languages/p32-directory-language",
  "/listings/p32-directory-listing-0",
  "/questions/p32-directory-question-0",
  "/newsletter",
  "/sign-in",
  "/sign-in/sent",
  "/submit",
  "/submit/status?token=invalid",
  "/legal",
  "/legal/privacy",
  "/legal/terms",
  "/legal/accessibility",
] as const;

const MEMBER_ROUTES = [
  "/member",
  "/member/saved",
  "/member/progress",
  "/member/interviews",
  "/member/interviews/history",
  "/member/settings",
  "/member/privacy",
] as const;

type Locale = "en" | "ar";
type Catalog = {
  prepkit: {
    account: {
      signIn: { emailLabel: string; submit: string };
      sent: { title: string };
    };
    growth: {
      submit: Record<string, string>;
    };
    console: {
      work: {
        reasonFor: string;
        actions: { approve: string };
      };
    };
  };
};

const catalogs = Object.fromEntries(
  (["en", "ar"] as const).map((locale) => [
    locale,
    JSON.parse(readFileSync(`messages/${locale}.json`, "utf8")) as Catalog,
  ]),
) as Record<Locale, Catalog>;

function projectDevice(name: string) {
  return name === "mobile" ? devices["iPhone 15"] : devices["Desktop Chrome"];
}

function fixtureHeaders() {
  fixtureIp += 1;
  return { "x-real-ip": `198.51.100.${fixtureIp}` };
}

function diagnostics(page: Page) {
  const failures: string[] = [];
  trackUnload(page);
  page.on("console", (message) => {
    if (message.type() !== "error") return;
    if (isCancelledPrefetchConsole(message.text())) return;
    if (isUnloadNoise(page, message.text())) return;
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

async function blockExternalNetwork(context: BrowserContext) {
  const external: string[] = [];
  await context.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (
      ["http:", "https:"].includes(url.protocol) &&
      !["localhost", "127.0.0.1"].includes(url.hostname)
    ) {
      external.push(url.origin);
      await route.abort("blockedbyclient");
      return;
    }
    await route.continue();
  });
  return external;
}

async function seed(
  context: BrowserContext,
  locale: Locale,
  role: "user" | "admin",
  suffix: string,
) {
  expect(seedSecret, "E2E_SEED_SECRET is required for prompt 54").toBeTruthy();
  expect(
    databaseUrl,
    "TEST_DATABASE_URL or DATABASE_URL is required for prompt 54",
  ).toBeTruthy();
  const response = await context.request.post("/api/test/seed-session", {
    headers: { "x-e2e-seed-secret": seedSecret! },
    data: {
      email: `prompt54-${locale}-${role}-${suffix}@example.test`,
      prepkitRole: role,
    },
  });
  expect(response.ok()).toBe(true);
  return (await response.json()) as { user: { id: string } };
}

async function assertAxe(page: Page, route: string) {
  const result = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  expect(
    result.violations.filter((violation) =>
      ["serious", "critical"].includes(violation.impact ?? ""),
    ),
    route,
  ).toEqual([]);
}

async function assertStructure(page: Page, locale: Locale, route: string) {
  const result = await page.evaluate(() => {
    const visible = (element: Element) => {
      const style = getComputedStyle(element);
      const box = element.getBoundingClientRect();
      return (
        style.display !== "none" &&
        style.visibility !== "hidden" &&
        box.width > 0 &&
        box.height > 0 &&
        !element.closest('[aria-hidden="true"], [inert]')
      );
    };
    const headings = [...document.querySelectorAll("h1,h2,h3,h4,h5,h6")]
      .filter(visible)
      .map((heading) => Number(heading.tagName.slice(1)));
    const headingSkips = headings.filter(
      (level, index) => index > 0 && level > (headings[index - 1] ?? 0) + 1,
    );
    const undersized: string[] = [];
    for (const element of document.querySelectorAll<HTMLElement>(
      'a[href],button,input:not([type="hidden"]),select,textarea,summary,[role="button"],[role="tab"],[role="checkbox"],[role="menuitem"]',
    )) {
      if (!visible(element) || element.closest(".sr-only")) continue;
      const box = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      if (
        element.tagName === "A" &&
        style.display === "inline" &&
        element.closest("p,li,td,dd,blockquote,figcaption")
      )
        continue;
      if (
        element instanceof HTMLInputElement &&
        ["checkbox", "radio"].includes(element.type) &&
        Array.from(element.labels ?? []).some(
          (label) => label.getBoundingClientRect().height >= 43.5,
        )
      )
        continue;
      if (box.width >= 43.5 && box.height >= 43.5) continue;
      const hit = getComputedStyle(element, "::after");
      if (
        hit.content !== "none" &&
        hit.position === "absolute" &&
        Number.parseFloat(hit.width) >= 43.5 &&
        Number.parseFloat(hit.height) >= 43.5
      )
        continue;
      undersized.push(
        `${element.tagName.toLowerCase()} ${Math.round(box.width)}x${Math.round(box.height)} ${(element.getAttribute("aria-label") ?? element.textContent ?? "").trim().slice(0, 40)}`,
      );
    }
    const milliseconds = (value: string) =>
      Math.max(
        0,
        ...value.split(",").map((part) => {
          const item = part.trim();
          return item.endsWith("ms")
            ? Number.parseFloat(item)
            : Number.parseFloat(item) * 1000;
        }),
      );
    const moving = [...document.querySelectorAll<HTMLElement>("*")]
      .filter(visible)
      .filter((element) => {
        const style = getComputedStyle(element);
        return (
          milliseconds(style.animationDuration) > 1 ||
          milliseconds(style.transitionDuration) > 1
        );
      })
      .map((element) => element.tagName.toLowerCase());
    return {
      h1: document.querySelectorAll("h1").length,
      main: document.querySelectorAll("main,[role=main]").length,
      headings,
      headingSkips,
      undersized,
      moving,
      reduced: matchMedia("(prefers-reduced-motion: reduce)").matches,
      overflow:
        document.documentElement.scrollWidth >
        document.documentElement.clientWidth + 1,
      codeDirections: [...document.querySelectorAll("code,pre")].map(
        (element) => getComputedStyle(element).direction,
      ),
      navigationDirections: [...document.querySelectorAll("nav")].map(
        (element) => getComputedStyle(element).direction,
      ),
    };
  });
  expect(result.h1, route).toBe(1);
  expect(result.main, route).toBe(1);
  expect(result.headings[0], route).toBe(1);
  expect(result.headingSkips, route).toEqual([]);
  expect(result.undersized, route).toEqual([]);
  expect(result.reduced, route).toBe(true);
  expect(result.moving, route).toEqual([]);
  expect(result.overflow, route).toBe(false);
  if (locale === "ar") {
    expect(result.navigationDirections.length, route).toBeGreaterThan(0);
    expect(result.navigationDirections, route).not.toContain("ltr");
    expect(result.codeDirections, route).not.toContain("rtl");
  }
}

async function assertFocus(page: Page, route: string) {
  // Start sequential focus navigation at the top of the document. A blur()
  // alone leaves Chromium's starting point on the blurred element, so on a
  // page that autofocuses a field (sign-in) the first Tab would skip past
  // the skip link even though it is the first focusable element.
  // Adding the probe node before hydration finishes is a mismatch (React
  // #418) that re-renders the tree and drops focus; wait for every
  // ClientButton to report that it has hydrated.
  await page.waitForFunction(
    () => !document.querySelector('[data-pk-hydration-gate="pending"]'),
  );
  await page.evaluate(() => {
    (document.activeElement as HTMLElement | null)?.blur();
    window.scrollTo(0, 0);
    const start = document.createElement("span");
    start.tabIndex = -1;
    start.id = "prompt54-focus-start";
    document.body.prepend(start);
    start.focus();
  });
  await page.keyboard.press("Tab");
  await page.evaluate(() =>
    document.getElementById("prompt54-focus-start")?.remove(),
  );
  const skip = page.locator('a[href="#main-content"]');
  await expect(skip, route).toBeFocused();
  const focus = await skip.evaluate((element) => {
    const style = getComputedStyle(element);
    return {
      outline: style.outlineStyle,
      width: Number.parseFloat(style.outlineWidth),
      ring: style.boxShadow,
    };
  });
  expect(
    (focus.outline !== "none" && focus.width > 0) || focus.ring !== "none",
    route,
  ).toBe(true);
  await page.keyboard.press("Enter");
  await expect(page.locator("#main-content"), route).toBeFocused();
}

async function auditRoutes(
  browser: Browser,
  projectName: string,
  locale: Locale,
  colorScheme: "light" | "dark",
  routes: readonly string[],
  role: "user" | "admin" | null,
) {
  const device = projectDevice(projectName);
  const context = await browser.newContext({
    ...device,
    extraHTTPHeaders: fixtureHeaders(),
    locale: locale === "ar" ? "ar-SA" : "en-US",
    colorScheme,
    reducedMotion: "reduce",
  });
  const external = await blockExternalNetwork(context);
  if (role)
    await seed(context, locale, role, `${colorScheme}-${projectName}-matrix`);
  const page = await context.newPage();
  const failures = diagnostics(page);
  for (const route of routes) {
    const path = `/${locale}${route}`;
    const response = await page.goto(path, { waitUntil: "domcontentloaded" });
    expect(response?.status(), path).toBe(200);
    await expect(page.locator("html"), path).toHaveAttribute(
      "dir",
      locale === "ar" ? "rtl" : "ltr",
    );
    await expect(page.locator("html"), path).toHaveClass(
      new RegExp(colorScheme),
    );
    await expect(page.getByRole("heading", { level: 1 }), path).toBeVisible();
    await assertAxe(page, path);
    await assertStructure(page, locale, path);
    await assertFocus(page, path);
    expect(failures, path).toEqual([]);
    failures.length = 0;

    await page.setViewportSize({ width: 320, height: 640 });
    // Right after a resize Chromium can still use the wide layout's padding
    // for a moment, so measure once the narrow layout has settled.
    await expect
      .poll(
        () =>
          page.evaluate(
            () =>
              document.documentElement.scrollWidth -
              document.documentElement.clientWidth,
          ),
        { message: `${path} at 320 CSS px`, timeout: 5_000 },
      )
      .toBeLessThanOrEqual(1);
    await page.setViewportSize(device.viewport ?? { width: 1280, height: 720 });
  }
  expect(external).toEqual([]);
  await context.close();
}

for (const locale of ["en", "ar"] as const) {
  for (const colorScheme of ["light", "dark"] as const) {
    test(`@prompt54 @a11y ${locale} ${colorScheme} every public and member route`, async ({
      browser,
    }, testInfo) => {
      test.setTimeout(900_000);
      await auditRoutes(
        browser,
        testInfo.project.name,
        locale,
        colorScheme,
        PUBLIC_ROUTES,
        null,
      );
      await auditRoutes(
        browser,
        testInfo.project.name,
        locale,
        colorScheme,
        MEMBER_ROUTES,
        "user",
      );
    });
  }
}

function trpc(data: unknown) {
  return JSON.stringify([{ result: { data } }]);
}

for (const locale of ["en", "ar"] as const) {
  test(`@prompt54 @a11y ${locale} keyboard search favorite magic-link and submission journeys`, async ({
    browser,
  }, testInfo) => {
    test.setTimeout(180_000);
    const context = await browser.newContext({
      ...projectDevice(testInfo.project.name),
      extraHTTPHeaders: fixtureHeaders(),
      locale: locale === "ar" ? "ar-SA" : "en-US",
      colorScheme: locale === "ar" ? "dark" : "light",
      reducedMotion: "reduce",
    });
    const external = await blockExternalNetwork(context);
    const page = await context.newPage();
    const failures = diagnostics(page);

    await page.goto(`/${locale}/browse`);
    const search = page
      .locator('main form[role="search"] input[name="q"]')
      .first();
    await search.focus();
    await page.keyboard.insertText("P32 synthetic resource 0");
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/search\?/);
    // Let the results finish streaming. Leaving mid-stream aborts the RSC
    // response, and React reports that as "Connection closed." on a client
    // navigation, where no document unload marks it as noise.
    await page.waitForLoadState("networkidle");
    const detail = page
      .locator(`a[href="/${locale}/listings/p32-directory-listing-0"]`)
      .first();
    await detail.focus();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(
      new RegExp(`/${locale}/listings/p32-directory-listing-0$`),
    );
    const favorite = page.getByRole("button", {
      name: locale === "ar" ? /^حفظ / : /^Save /,
    });
    await expect(favorite).toBeEnabled();
    await favorite.evaluate((element) => {
      element.setAttribute("data-prompt54-favorite", "true");
    });
    const stableFavorite = page.locator('[data-prompt54-favorite="true"]');
    await favorite.focus();
    await page.keyboard.press("Space");
    await expect(stableFavorite).toHaveAttribute("aria-pressed", "true");
    await expect(stableFavorite).toHaveAttribute("aria-busy", "false");

    await page.route("**/api/auth/sign-in/magic-link", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ status: true }),
      });
    });
    await page.goto(`/${locale}/sign-in?next=/${locale}/member`);
    const signIn = catalogs[locale].prepkit.account.signIn;
    const email = page.getByLabel(signIn.emailLabel);
    await email.focus();
    await page.keyboard.insertText(`prompt54-${locale}@example.test`);
    const magicLink = page.getByRole("button", { name: signIn.submit });
    // The button is disabled until the form hydrates (a native submit would
    // put the address in the URL). A keyboard user cannot reach it before
    // then either, so wait for it instead of pressing Enter on nothing.
    await expect(magicLink).toBeEnabled();
    await magicLink.focus();
    await page.keyboard.press("Enter");
    // The sign-in page shows the sent state in place (SignInCard onSent);
    // only the contextual dialog navigates to /sign-in/sent.
    const sent = catalogs[locale].prepkit.account.sent;
    await expect(page.getByRole("heading", { name: sent.title })).toBeVisible();
    await expect(
      page.getByText(`prompt54-${locale}@example.test`),
    ).toBeVisible();
    expect(new URL(page.url()).pathname).toBe(`/${locale}/sign-in`);
    await page.unroute("**/api/auth/sign-in/magic-link");

    await seed(
      context,
      locale,
      "user",
      `${testInfo.project.name}-journey-${randomUUID()}`,
    );
    await page.route(/\/api\/trpc\/submissions\..*/, async (route) => {
      const data = route.request().url().includes("duplicateHint")
        ? { kind: "none" }
        : {
            kind: "created",
            status: "pending",
            statusToken: "prompt54-synthetic-status-token",
          };
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: trpc(data),
      });
    });
    await page.goto(`/${locale}/submit`);
    // Type after the form hydrates: text typed into a controlled field
    // while React hydrates it can be reset (seen once on a loaded host).
    await page.waitForLoadState("networkidle");
    const submit = catalogs[locale].prepkit.growth.submit;
    for (const [label, value] of [
      [submit.urlLabel!, "https://resource.example.invalid/prompt54"],
      [submit.titleLabel!, "Prompt 54 synthetic resource"],
      [submit.descriptionLabel!, "Deterministic keyboard submission fixture."],
      [submit.publisherLabel!, "Prompt 54 publisher"],
    ] as const) {
      const input = page.getByLabel(label);
      await input.focus();
      await page.keyboard.insertText(value);
    }
    const type = page.getByLabel(submit.typeLabel!);
    await type.focus();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    const category = page.getByRole("checkbox").first();
    await category.focus();
    await page.keyboard.press("Space");
    const original = page.getByLabel(submit.originalLabel!);
    await original.focus();
    await page.keyboard.press("Space");
    const submitButton = page.getByRole("button", { name: submit.submit! });
    await submitButton.focus();
    await page.keyboard.press("Enter");
    await expect(
      page.getByRole("heading", { name: submit.sentTitle! }),
    ).toBeVisible();
    await assertAxe(page, `${locale} keyboard journeys`);
    expect(failures).toEqual([]);
    expect(external).toEqual([]);
    await context.close();
  });
}
