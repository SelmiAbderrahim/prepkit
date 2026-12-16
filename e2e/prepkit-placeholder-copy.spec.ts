import { type BrowserContext, type Page, devices } from "@playwright/test";
import { expect, test } from "./support/test";

/**
 * Prompt 61, P1.3: no rendered `TODO:` placeholder on any public, member,
 * or error/404 route, in the server HTML or after hydration, in
 * visible text or in accessible names (aria-label, alt, title, placeholder
 * and the accessibility tree). The build guard
 * (`scripts/guard-placeholder-copy.mjs`) checks catalogs and source; this
 * spec checks what a visitor actually receives.
 *
 * Dynamic routes use the `p32-directory` fixtures that the directory, SEO,
 * i18n and accessibility suites already seed and visit.
 */

const PLACEHOLDER = /\bTODO\s*[:：]/;
const seedSecret = process.env.E2E_SEED_SECRET;

const PUBLIC_ROUTES = [
  "",
  "/browse",
  "/search?q=graph",
  "/search?q=zzzz-no-match",
  "/sitemap",
  "/faq",
  "/roadmaps",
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
  "/sign-in",
  "/sign-in/sent",
  "/sign-out",
  "/session-expired",
  "/submit",
  "/legal",
  "/legal/about",
  "/legal/privacy",
  "/legal/terms",
] as const;

/** Error and not-found states; null leaves the status to other suites. */
const ERROR_ROUTES = [
  ["/p61-no-such-page", 404],
  ["/listings/does-not-exist", 404],
  ["/submit/status?token=invalid", null],
] as const;

const MEMBER_ROUTES = [
  "/member",
  "/member/saved",
  "/member/progress",
  "/member/interviews",
  "/member/interviews?mode=behavioral&draft=1",
  "/member/settings",
  "/member/privacy",
  "/member/support",
  "/member/support/new",
  "/member/p61-unknown-section",
] as const;

function projectDevice(name: string) {
  return name === "mobile" ? devices["iPhone 15"] : devices["Desktop Chrome"];
}

async function seed(context: BrowserContext, locale: string) {
  expect(seedSecret, "E2E_SEED_SECRET is required for prompt 61").toBeTruthy();
  const response = await context.request.post("/api/test/seed-session", {
    headers: { "x-e2e-seed-secret": seedSecret as string },
    data: {
      email: `prompt61-placeholder-${locale}@example.test`,
    },
  });
  expect(response.ok()).toBe(true);
}

/** Visible text, accessible-name attributes and the accessibility tree. */
async function renderedCopy(page: Page) {
  const fromDom = await page.evaluate(() => {
    const names: string[] = [document.title, document.body.innerText];
    for (const element of document.querySelectorAll(
      "[aria-label],[alt],[title],[placeholder],[aria-description],[aria-roledescription]",
    ))
      for (const attribute of [
        "aria-label",
        "alt",
        "title",
        "placeholder",
        "aria-description",
        "aria-roledescription",
      ]) {
        const value = element.getAttribute(attribute);
        if (value) names.push(value);
      }
    return names.join("\n");
  });
  const tree = await page.locator("body").ariaSnapshot();
  return `${fromDom}\n${tree}`;
}

async function assertNoPlaceholder(
  page: Page,
  context: BrowserContext,
  path: string,
  status: number | null = 200,
) {
  // Server HTML (streamed RSC payload included) before any script runs.
  const html = await context.request.get(path);
  if (status !== null) expect(html.status(), `${path} SSR status`).toBe(status);
  const body = await html.text();
  expect(body.match(PLACEHOLDER)?.[0] ?? null, `${path} SSR HTML`).toBeNull();

  // After hydration.
  const response = await page.goto(path);
  if (status !== null)
    expect(response?.status(), `${path} status`).toBe(status);
  await page.waitForLoadState("networkidle");
  const copy = await renderedCopy(page);
  const match = copy.split("\n").find((line) => PLACEHOLDER.test(line));
  expect(match ?? null, `${path} rendered copy`).toBeNull();
}

for (const locale of ["en", "ar", "fr", "zh"] as const) {
  test(`@prepkit-placeholder ${locale} public and error routes render no TODO: copy`, async ({
    browser,
  }, testInfo) => {
    test.setTimeout(240_000);
    const context = await browser.newContext({
      ...projectDevice(testInfo.project.name),
      reducedMotion: "reduce",
    });
    const page = await context.newPage();
    for (const route of PUBLIC_ROUTES)
      await assertNoPlaceholder(page, context, `/${locale}${route}`);
    for (const [route, status] of ERROR_ROUTES)
      await assertNoPlaceholder(page, context, `/${locale}${route}`, status);

    // The founder section and each opened sample report, after interaction.
    await page.goto(`/${locale}`);
    await page.waitForLoadState("networkidle");
    const founder = page.locator("#pk-landing-founder");
    await expect(founder).toBeVisible();
    await expect(founder.locator("img")).toHaveCount(1);
    const toggles = page.locator('#pk-landing-try [aria-controls*="sample"]');
    const tabs = page.locator('#pk-landing-try [role="tab"]');
    for (let index = 0; index < (await tabs.count()); index += 1) {
      await tabs.nth(index).click();
      await toggles.nth(index).click();
      await expect(toggles.nth(index)).toHaveAttribute("aria-expanded", "true");
    }
    const copy = await renderedCopy(page);
    expect(
      copy.split("\n").find((line) => PLACEHOLDER.test(line)) ?? null,
    ).toBeNull();
    await context.close();
  });
}

for (const locale of ["en", "ar"] as const) {
  test(`@prepkit-placeholder ${locale} member routes render no TODO: copy`, async ({
    browser,
  }, testInfo) => {
    test.setTimeout(180_000);
    const context = await browser.newContext({
      ...projectDevice(testInfo.project.name),
      reducedMotion: "reduce",
    });
    await seed(context, locale);
    const page = await context.newPage();
    for (const route of MEMBER_ROUTES)
      await assertNoPlaceholder(
        page,
        context,
        `/${locale}${route}`,
        // The unknown member section is still a soft 404 (HTTP 200, audit
        // A22); its status belongs to the P4.5 member not-found work, so
        // this suite checks only its copy, like the other error routes.
        route === "/member/p61-unknown-section" ? null : 200,
      );
    await context.close();
  });
}
