import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";

import AxeBuilder from "@axe-core/playwright";
import {
  type Browser,
  type BrowserContext,
  type Page,
  devices,
} from "@playwright/test";
import postgres from "postgres";
import { allowConsoleError, expect, test } from "./support/test";

import {
  isCancelledFetchPageError,
  isCancelledPrefetchConsole,
  isCancelledRequest,
  isUnloadNoise,
  trackUnload,
} from "./support/diagnostics";

/**
 * Prompt 61, Phase 4 browser gates (P4.9) on the fixture runtime:
 *
 * - header Practice is member-aware; Directory lists questions, companies
 *   and the company AI-policy index, which renders dated/unknown states and
 *   noindex filter views
 * - company Save: guest intent, offline retry, sign-in merge, Saved and
 *   Overview reconciliation, the policy-index fallback link and removal
 * - one command palette: shortcut, no interception while typing, focus
 *   return, labeled touch trigger, no-JS link
 * - slim footer; member 404 for unknown nested URLs keeps the member shell;
 *   public and global 404s show no private context
 * - Overview Continue (roadmap deep link) and Go to card columns
 * - hero sample report paints its rows at once and reads without JS
 *
 * Synthetic data only: one approved company without a company page, named
 * with a per-run token, in the disposable database.
 */

type Locale = "en" | "ar";
type Catalog = Record<string, any>;

const seedSecret = process.env.E2E_SEED_SECRET;
const databaseUrl = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];
const FIXTURE_COMPANY = "P32 Synthetic Company";
const FIXTURE_COMPANY_SLUG = "p32-directory-company";
const FIXTURE_ROADMAP = "p32-directory-role";
const FIXTURE_COMPANY_PAGE = "P32 company guide en";

function catalog(locale: Locale): Catalog {
  return JSON.parse(readFileSync(`messages/${locale}.json`, "utf8")).prepkit;
}

function projectDevice(name: string) {
  if (name === "mobile") return devices["iPhone 15"];
  return name === "webkit"
    ? devices["Desktop Safari"]
    : devices["Desktop Chrome"];
}

function clientHeaders(seedText: string) {
  let hash = 0;
  for (const char of seedText) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  const address = `198.51.100.${10 + (hash % 240)}`;
  return { "x-real-ip": address, "x-forwarded-for": address };
}

function sql() {
  expect(databaseUrl, "TEST_DATABASE_URL or DATABASE_URL").toBeTruthy();
  return postgres(databaseUrl as string, { max: 1, prepare: false });
}

function watch(page: Page, expected: (url: string, status: number) => boolean) {
  const errors: string[] = [];
  trackUnload(page);
  // Prompt 70 V.4: this spec accounts for its own expected resource
  // errors below; the shared fixture defers to it for these only.
  allowConsoleError(page, /status of 404/);
  page.on("console", (message) => {
    if (message.type() !== "error") return;
    const text = message.text();
    if (isCancelledPrefetchConsole(text) || isUnloadNoise(page, text)) return;
    // The browser logs every expected 404 document as a failed resource.
    if (/status of 404/.test(text)) return;
    errors.push(`console: ${text}`);
  });
  page.on("pageerror", (error) => {
    if (isCancelledFetchPageError(error.message)) return;
    if (isUnloadNoise(page, error.message)) return;
    errors.push(`page: ${error.message}`);
  });
  page.on("requestfailed", (request) => {
    const failure = request.failure()?.errorText ?? "failed";
    if (isCancelledRequest(failure)) return;
    errors.push(`request: ${request.url()} ${failure}`);
  });
  page.on("response", (response) => {
    if (
      response.status() >= 400 &&
      !expected(response.url(), response.status())
    )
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
      nodes: item.nodes.slice(0, 5).map((node) => node.target.join(" ")),
    }));
  expect(blocking, `axe ${label}`).toEqual([]);
}

async function newContext(
  browser: Browser,
  project: string,
  locale: Locale,
  label: string,
  options: { javaScriptEnabled?: boolean; motion?: boolean } = {},
) {
  const context = await browser.newContext({
    ...projectDevice(project),
    locale: locale === "ar" ? "ar-SA" : "en-US",
    reducedMotion: options.motion ? "no-preference" : "reduce",
    javaScriptEnabled: options.javaScriptEnabled ?? true,
    extraHTTPHeaders: clientHeaders(`p61-p4-${project}-${locale}-${label}`),
  });
  context.setDefaultNavigationTimeout(60_000);
  context.setDefaultTimeout(30_000);
  return context;
}

async function seed(context: BrowserContext, label: string): Promise<string> {
  expect(seedSecret, "E2E_SEED_SECRET is required").toBeTruthy();
  const email = `p61-p4-${label}-${randomUUID().slice(0, 8)}@example.test`;
  const response = await context.request.post("/api/test/seed-session", {
    headers: { "x-e2e-seed-secret": seedSecret as string },
    data: { email },
  });
  expect(response.ok()).toBe(true);
  return email;
}

/** One approved company with no company page, so Saved falls back. */
async function seedCompany(db: postgres.Sql, token: string) {
  const name = `P61 Phase Four ${token}`;
  const slug = `p61-p4-${token}`;
  await db`insert into prepkit_companies
    (slug, name, allows_ai, ai_policy_notes, policy_source_url,
     source_published_at, verified_at, verification_status, status)
    values (${slug}, ${name}, 'no', ${"Synthetic policy note for a browser gate."},
      ${`https://example.invalid/${slug}/policy`}, now() - interval '20 days',
      now() - interval '2 days', 'verified', 'approved')`;
  return { name, slug };
}

async function settled(page: Page) {
  await page.waitForLoadState("networkidle");
}

const isMobile = (project: string) => project === "mobile";

// ── 1. header Practice, Directory links and the AI-policy index ─────────────

for (const locale of ["en", "ar"] as const) {
  test(`@prepkit-61-p4 ${locale} member-aware Practice, Directory indexes and company AI policies`, async ({
    browser,
  }, testInfo) => {
    test.setTimeout(150_000);
    const t = catalog(locale);
    const db = sql();
    const token = randomUUID().slice(0, 8);
    const company = await seedCompany(db, token);
    const context = await newContext(
      browser,
      testInfo.project.name,
      locale,
      "nav",
    );
    const page = await context.newPage();
    const errors = watch(page, () => false);
    try {
      await page.goto(`/${locale}/faq`);
      await settled(page);
      const header = page.locator("header").first();
      // Visitors try practice on the landing; nothing personal is rendered.
      await expect(
        header.locator(`a[href="/${locale}#pk-landing-try"]`).first(),
      ).toBeAttached();
      await expect(
        header.locator(`a[href="/${locale}/member/interviews"]`),
      ).toHaveCount(0);

      // Directory: questions, companies and the policy index.
      if (isMobile(testInfo.project.name)) {
        await header.getByRole("button", { name: t.shell.nav.menu }).click();
      } else {
        await header
          .getByRole("button", { name: t.shell.nav.directory })
          .click();
      }
      const menu = page.getByRole(
        isMobile(testInfo.project.name) ? "dialog" : "menu",
      );
      for (const [key, href] of [
        ["questions", `/${locale}/questions`],
        ["companies", `/${locale}/companies`],
        ["companyPolicies", `/${locale}/companies/ai-policies`],
      ] as const)
        await expect(
          menu.getByRole(
            isMobile(testInfo.project.name) ? "link" : "menuitem",
            { name: t.shell.nav[key], exact: true },
          ),
        ).toHaveAttribute("href", href);
      await page.keyboard.press("Escape");

      for (const path of ["questions", "companies"]) {
        const response = await page.goto(`/${locale}/${path}`);
        expect(response?.status(), path).toBe(200);
        await expect(page.locator("h1")).toBeVisible();
      }

      // The policy index: every approved company, state shown as dated.
      const response = await page.goto(`/${locale}/companies/ai-policies`);
      expect(response?.status()).toBe(200);
      await settled(page);
      await expect(
        page.getByRole("heading", {
          level: 1,
          name: t.companies.policyIndex.heading,
        }),
      ).toBeVisible();
      await expect(page.locator('meta[name="robots"]')).not.toHaveAttribute(
        "content",
        /noindex/,
      );
      const entry = page.locator(`#company-${company.slug}`);
      await expect(entry).toContainText(company.name);
      await expect(entry).toContainText(t.companies.allowsAI.no);
      // The fixture company's state is unknown and stays unknown.
      await expect(
        page.locator(`#company-${FIXTURE_COMPANY_SLUG}`),
      ).toContainText(t.companies.allowsAI.unknown);
      await expect(
        page.getByRole("link", { name: FIXTURE_COMPANY }),
      ).toHaveAttribute("href", `/${locale}/companies/${FIXTURE_COMPANY_SLUG}`);
      await axe(page, `${locale} policy index`);

      // Filter views are crawlable links but noindex pages.
      await page
        .getByRole("navigation", { name: t.companies.policyIndex.filterLabel })
        .getByRole("link", { name: new RegExp(t.companies.allowsAI.no) })
        .click();
      await expect(page).toHaveURL(/policy=no$/);
      await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
        "content",
        /noindex/,
      );
      await expect(page.locator(`#company-${company.slug}`)).toBeVisible();
      await expect(
        page.locator(`#company-${FIXTURE_COMPANY_SLUG}`),
      ).toHaveCount(0);

      // Members go straight to practice, from the same public page.
      await seed(context, `nav-${locale}`);
      await page.goto(`/${locale}/faq`);
      await settled(page);
      await expect(
        header.locator(`a[href="/${locale}/member/interviews"]`).first(),
      ).toBeAttached();
      await expect(
        header.locator(`a[href="/${locale}#pk-landing-try"]`),
      ).toHaveCount(0);
      expect(errors).toEqual([]);
    } finally {
      await db`delete from prepkit_companies where slug = ${company.slug}`;
      await db.end();
      await context.close();
    }
  });
}

// ── 2. company Save: guest intent, retry, merge, Saved and Overview ─────────

test("@prepkit-61-p4 en company Save from the hub and policy index merges into Saved and Overview", async ({
  browser,
}, testInfo) => {
  test.setTimeout(150_000);
  const t = catalog("en");
  const db = sql();
  const token = randomUUID().slice(0, 8);
  const company = await seedCompany(db, token);
  const context = await newContext(
    browser,
    testInfo.project.name,
    "en",
    "save",
  );
  const page = await context.newPage();
  const errors = watch(page, () => false);
  try {
    // The company hub card is saveable too.
    await page.goto("/en/companies");
    await settled(page);
    await expect(
      page.getByRole("button", {
        name: new RegExp(`^Save.*${FIXTURE_COMPANY_PAGE}`),
      }),
    ).toBeVisible();

    await page.goto("/en/companies/ai-policies");
    await settled(page);
    const save = page
      .locator(`#company-${company.slug}`)
      .getByRole("button", { name: /^Saved?/ });
    await save.click();
    await expect(save).toHaveAttribute("aria-pressed", "true");
    await page.reload();
    await settled(page);
    await expect(
      page
        .locator(`#company-${company.slug}`)
        .getByRole("button", { name: /^Saved/ }),
    ).toBeVisible();

    // Sign in; the device copy merges once into the account.
    await seed(context, "save");
    await page.reload();
    await settled(page);
    await page
      .getByRole("button", { name: t.detail.actions.sync.action })
      .click();
    await expect(page.getByText("Added to your account.")).toBeVisible();
    await expect
      .poll(() =>
        page.evaluate(() => localStorage.getItem("prepkit:guest-state")),
      )
      .toBeNull();

    // Offline is reported and nothing changes; the retry then lands.
    const fixtureSave = page
      .locator(`#company-${FIXTURE_COMPANY_SLUG}`)
      .getByRole("button", { name: /^Saved?/ });
    await expect(fixtureSave).toHaveAttribute("aria-pressed", "false");
    await context.setOffline(true);
    await fixtureSave.click();
    await expect(
      page
        .getByRole("status")
        .filter({ hasText: /offline/i })
        .first(),
    ).toBeVisible();
    await expect(fixtureSave).toHaveAttribute("aria-pressed", "false");
    await context.setOffline(false);
    const persisted = page.waitForResponse(
      (response) =>
        response.url().includes("roadmaps.toggleFavorite") &&
        response.status() === 200,
    );
    await fixtureSave.click();
    await persisted;
    await expect(fixtureSave).toHaveAttribute("aria-pressed", "true");

    // Saved, Companies tab: the page link and the policy-entry fallback.
    await page.goto("/en/member/saved?type=company");
    await settled(page);
    await expect(
      page.getByRole("link", { name: FIXTURE_COMPANY }),
    ).toHaveAttribute("href", `/en/companies/${FIXTURE_COMPANY_SLUG}`);
    const fallback = page.getByRole("link", { name: company.name });
    await expect(fallback).toHaveAttribute(
      "href",
      `/en/companies/ai-policies#company-${company.slug}`,
    );
    await axe(page, "saved companies");
    await fallback.click();
    await expect(page.locator(`#company-${company.slug}`)).toBeInViewport();

    // Overview lists both straight away.
    await page.goto("/en/member");
    await settled(page);
    await expect(page.getByRole("link", { name: company.name })).toBeVisible();

    // Removing both leaves the Companies tab with its discovery action.
    await page.goto("/en/companies/ai-policies");
    await settled(page);
    for (const id of [company.slug, FIXTURE_COMPANY_SLUG]) {
      const button = page
        .locator(`#company-${id}`)
        .getByRole("button", { name: /^Saved?/ });
      // The pressed state is optimistic; wait for the server before
      // leaving, or the navigation cancels the write (seen in WebKit).
      const removed = page.waitForResponse(
        (response) =>
          response.url().includes("roadmaps.toggleFavorite") &&
          response.status() === 200,
      );
      await button.click();
      await removed;
      await expect(button).toHaveAttribute("aria-pressed", "false");
    }
    await page.goto("/en/member/saved?type=company");
    await expect(
      page.getByRole("link", { name: t.member.saved.browseCompanies }),
    ).toHaveAttribute("href", "/en/companies/ai-policies");
    expect(errors).toEqual([]);
  } finally {
    await db`delete from prepkit_favorites where target_type = 'company' and target_id in (select id from prepkit_companies where slug = ${company.slug})`;
    await db`delete from prepkit_companies where slug = ${company.slug}`;
    await db.end();
    await context.close();
  }
});

// ── 3. command palette ──────────────────────────────────────────────────────

test("@prepkit-61-p4 en command palette: shortcut, typing guard, focus return, touch trigger, no-JS link", async ({
  browser,
}, testInfo) => {
  test.setTimeout(120_000);
  const t = catalog("en");
  const context = await newContext(
    browser,
    testInfo.project.name,
    "en",
    "palette",
  );
  const page = await context.newPage();
  const errors = watch(page, () => false);
  const trigger = page
    .locator("header [data-pk-palette-trigger]")
    .filter({ visible: true });
  await page.goto("/en/faq");
  await settled(page);
  await expect(trigger).toHaveCount(1);
  await expect(trigger).toHaveAccessibleName(new RegExp(t.shell.nav.search));

  if (!isMobile(testInfo.project.name)) {
    // From a focused link: open with the shortcut, close, focus returns.
    const brand = page.locator("header a").first();
    await brand.focus();
    await expect(async () => {
      await page.keyboard.press("ControlOrMeta+k");
      await expect(page.getByRole("dialog")).toBeVisible({ timeout: 1_000 });
    }).toPass();
    await expect(
      page.getByRole("dialog").locator("input[name=q]"),
    ).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(brand).toBeFocused();
  }

  // The labeled trigger (the only way on touch) opens the same dialog.
  await trigger.click();
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await page.keyboard.type("graphs");
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();

  // Members: the trigger shows on every width; typing elsewhere is safe.
  await seed(context, "palette");
  await page.goto("/en/member/settings");
  await settled(page);
  await expect(trigger).toHaveCount(1);
  const field = page.locator('main input[name="name"]');
  await field.focus();
  await page.keyboard.press("ControlOrMeta+k");
  await page.keyboard.press("/");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(field).toBeFocused();
  expect(errors).toEqual([]);
  await context.close();

  // Without JavaScript the trigger is a link to the server search page.
  const noJs = await newContext(
    browser,
    testInfo.project.name,
    "en",
    "palette-nojs",
    { javaScriptEnabled: false },
  );
  const plain = await noJs.newPage();
  await plain.goto("/en/faq");
  await expect(
    plain.locator("header a[data-pk-palette-trigger]"),
  ).toHaveAttribute("href", "/en/search");
  await noJs.close();
});

// ── 4. slim footer and 404s ─────────────────────────────────────────────────

for (const locale of ["en", "ar"] as const) {
  test(`@prepkit-61-p4 ${locale} slim footer, member 404 keeps the shell, public 404s stay private`, async ({
    browser,
  }, testInfo) => {
    test.setTimeout(120_000);
    const t = catalog(locale);
    const context = await newContext(
      browser,
      testInfo.project.name,
      locale,
      "404",
    );
    const page = await context.newPage();
    const errors = watch(page, (_url, status) => status === 404);
    const email = await seed(context, `404-${locale}`);

    // An unknown nested member URL: still inside the member shell.
    // The member layout streams under its loading boundary, so this is a
    // soft 404: private, uncached and noindex (decision D7).
    const member = await page.goto(`/${locale}/member/saved/p61/missing`);
    expect(member?.status()).toBe(200);
    expect(member?.headers()["cache-control"]).toContain("no-store");
    await expect(
      page.locator('meta[name="robots"][content*="noindex"]').first(),
    ).toBeAttached();
    await expect(
      page.getByRole("heading", {
        level: 1,
        name: t.shell.boundary.notFoundTitle,
      }),
    ).toBeVisible();
    await expect(page.locator("aside[data-collapsed]")).toBeAttached();
    const main = page.locator("main");
    for (const [name, href] of [
      [t.shell.member.dashboard, `/${locale}/member`],
      [t.shell.nav.search, `/${locale}/search`],
      [t.shell.nav.practice, `/${locale}/member/interviews`],
    ])
      await expect(
        main.getByRole("link", { name, exact: true }),
      ).toHaveAttribute("href", href);
    await expect(page.locator("[data-pk-slim-footer]")).toBeVisible();
    await expect(page.locator("#pk-footer-product")).toHaveCount(0);
    await axe(page, `${locale} member 404`);

    // Member pages carry the slim footer with legal links. Prompt 62 P1-2:
    // language lives in the header (and Settings), not in this footer.
    await page.goto(`/${locale}/member`);
    await settled(page);
    const slim = page.locator("[data-pk-slim-footer]");
    await expect(slim).toBeVisible();
    await expect(
      slim.locator(`a[href="/${locale}/legal/privacy"]`),
    ).toBeVisible();
    const language = { name: new RegExp(t.shell.locale.label) };
    await expect(slim.getByRole("button", language)).toHaveCount(0);
    await expect(
      page.getByRole("banner").getByRole("button", language),
    ).toBeAttached();

    // A public detail 404 and a global 404: slim footer, nothing personal.
    for (const path of [
      `/${locale}/listings/p61-p4-missing`,
      `/${locale}/p61-p4-missing/deeper`,
    ]) {
      const response = await page.goto(path);
      expect(response?.status(), path).toBe(404);
      await expect(page.locator("[data-pk-slim-footer]")).toBeVisible();
      await expect(page.locator("#pk-footer-product")).toBeHidden();
      await expect(page.locator("aside[data-collapsed]")).toHaveCount(0);
      expect(await page.content()).not.toContain(email);
    }
    // Marketing pages keep the full footer.
    await page.goto(`/${locale}/faq`);
    await expect(page.locator("#pk-footer-product")).toBeAttached();
    await expect(page.locator("[data-pk-slim-footer]")).toHaveCount(0);
    expect(errors).toEqual([]);
    await context.close();
  });
}

// ── 5. Overview Continue and Go to cards ────────────────────────────────────

test("@prepkit-61-p4 en Overview continues the latest roadmap and fits its Go to cards", async ({
  browser,
}, testInfo) => {
  test.setTimeout(120_000);
  const t = catalog("en");
  const context = await newContext(
    browser,
    testInfo.project.name,
    "en",
    "continue",
  );
  const page = await context.newPage();
  const errors = watch(page, () => false);
  await seed(context, "continue");
  await page.goto("/en/member");
  await settled(page);
  const section = page.getByRole("region", {
    name: t.member.dashboard.continueHeading,
  });
  // A brand-new member sees the first-use panel instead.
  await expect(section).toHaveCount(0);

  await page.goto(`/en/roadmaps/${FIXTURE_ROADMAP}`);
  await settled(page);
  const box = page.getByRole("checkbox").first();
  await box.click();
  await expect(box).toBeChecked();

  await page.goto("/en/member");
  await settled(page);
  await expect(section).toBeVisible();
  const link = section.getByRole("link", {
    name: t.member.dashboard.continueRoadmapAction,
  });
  await expect(link).toHaveAttribute(
    "href",
    `/en/roadmaps/${FIXTURE_ROADMAP}#roadmap-progress`,
  );

  const columns = await page
    .locator(".pk-shortcuts-grid")
    .evaluate(
      (grid) => getComputedStyle(grid).gridTemplateColumns.split(" ").length,
    );
  expect(columns).toBe(isMobile(testInfo.project.name) ? 1 : 4);
  const overflow = await page
    .locator(".pk-shortcuts-grid a")
    .evaluateAll((cards) =>
      cards.some((card) => card.scrollWidth > card.clientWidth + 1),
    );
  expect(overflow).toBe(false);
  await axe(page, "overview");

  await link.click();
  await expect(page).toHaveURL(
    new RegExp(`/en/roadmaps/${FIXTURE_ROADMAP}#roadmap-progress$`),
  );
  await expect(page.locator("#roadmap-progress")).toBeInViewport();
  expect(errors).toEqual([]);
  await context.close();
});

// ── 6. hero sample report ───────────────────────────────────────────────────

test("@prepkit-61-p4 en hero report paints final rows at once and reads without JavaScript", async ({
  browser,
}, testInfo) => {
  const t = catalog("en");
  const motion = await newContext(
    browser,
    testInfo.project.name,
    "en",
    "hero",
    { motion: true },
  );
  const page = await motion.newPage();
  await page.goto("/en", { waitUntil: "commit" });
  // Prompt 62 P2-11: the rows are no longer staged (`data-seq`); each is a
  // `data-report-row` rendered finished on the server.
  await page.waitForSelector(".pk-report [data-report-row]");
  // Sampled at first paint: no row starts transparent.
  const opacities = await page
    .locator(".pk-report [data-report-row]")
    .evaluateAll((rows) => rows.map((row) => getComputedStyle(row).opacity));
  expect(opacities.length).toBeGreaterThan(3);
  expect(opacities.every((value) => Number(value) === 1)).toBe(true);
  await motion.close();

  const noJs = await newContext(
    browser,
    testInfo.project.name,
    "en",
    "hero-nojs",
    { javaScriptEnabled: false },
  );
  const plain = await noJs.newPage();
  await plain.goto("/en");
  const report = plain.locator(".pk-report");
  await expect(report).toContainText(t.landing.demo.label);
  await expect(report.locator("dd")).not.toHaveCount(0);
  // Final scores are in the server HTML. Prompt 62 P2-13: each score is one
  // visible text node such as "3/4", not a hidden copy beside a counter.
  await expect(
    report.locator("[data-report-row] dd").filter({ hasText: /^\d\/\d$/ }),
  ).not.toHaveCount(0);
  await noJs.close();
});
