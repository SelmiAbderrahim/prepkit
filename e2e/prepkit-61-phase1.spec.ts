import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { knownMagicLinkToken } from "./magic-link";

import AxeBuilder from "@axe-core/playwright";
import {
  type BrowserContext,
  type Locator,
  type Page,
  type Request,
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
import { expectDone, pressMark, stepHeader } from "./support/roadmap-timeline";

/**
 * Prompt 61, Phase 1 browser gates (P1.4, P1.6 to P1.11) on the fixture
 * corpus (`p32-directory-*`, one 30-node roadmap):
 *
 * - landing answer -> real magic link -> restored composer (same tab,
 *   another tab, signed-in member, existing member draft, blocked storage),
 *   with the answer never in a URL or a request;
 * - "See a sample report" without account, key, or provider call;
 * - roadmap discovery -> save -> track -> refresh -> Progress/Saved, search
 *   kind, and progress past 25 steps;
 * - founder identity;
 * - axe (WCAG 2.1 A/AA tags) on the changed routes in en and ar.
 *
 * Provider and model-catalog calls are mocked in the browser; nothing
 * reaches openrouter.ai. Accounts are synthetic `@example.test` addresses.
 */

type Locale = "en" | "ar";
type Catalog = Record<string, any>;

const seedSecret = process.env.E2E_SEED_SECRET;
const databaseUrl = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
const ROADMAP_ROLE_PATH = "/roadmaps/p32-directory-role";
const ROADMAP_SELF_PATH = "/roadmaps/p32-directory-roadmap";
const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];
// P2.4: `interview.models` returns the shared eligible catalog.
const MOCK_MODELS = {
  models: ["anthropic/claude-sonnet-5.5", "openai/gpt-6.1-sol"].map((id) => ({
    id,
    label: id,
    inputPricePer1k: "0.002",
    outputPricePer1k: "0.01",
    contextLength: 1000000,
    outputLimit: "max_tokens",
    recommended: false,
  })),
  stale: false,
  fetchedAt: "2026-10-03T00:00:00.000Z",
};

function catalog(locale: Locale): Catalog {
  return JSON.parse(readFileSync(`messages/${locale}.json`, "utf8")).prepkit;
}

function projectDevice(name: string) {
  if (name === "mobile") return devices["iPhone 15"];
  return name === "webkit"
    ? devices["Desktop Safari"]
    : devices["Desktop Chrome"];
}

/** One documentation-range address per case: no shared sign-in budget. */
function clientHeaders(seedText: string) {
  let hash = 0;
  for (const char of seedText) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  const address = `198.51.100.${10 + (hash % 200)}`;
  return { "x-real-ip": address, "x-forwarded-for": address };
}

type Watch = {
  errors: string[];
  urls: string[];
  bodies: string[];
  /** Responses a case expects to be negative, e.g. the 26th node. */
  expectNegative: (pattern: RegExp, status: number) => void;
};

function watch(page: Page): Watch {
  const errors: string[] = [];
  const urls: string[] = [];
  const bodies: string[] = [];
  const expected: { pattern: RegExp; status: number; seen: number }[] = [];
  trackUnload(page);
  // Prompt 70 V.4: this spec accounts for its own expected resource
  // errors below; the shared fixture defers to it for these only.
  allowConsoleError(
    page,
    /Failed to load resource: the server responded with a status of 4\d\d/,
  );
  page.on("console", (message) => {
    if (message.type() !== "error") return;
    const text = message.text();
    if (isCancelledPrefetchConsole(text)) return;
    if (isUnloadNoise(page, text)) return;
    // The browser logs every expected negative response as a resource error.
    if (
      expected.some((item) => item.seen > 0) &&
      /Failed to load resource: the server responded with a status of (4\d\d)/.test(
        text,
      )
    ) {
      const status = Number(text.match(/status of (\d{3})/)?.[1]);
      if (expected.some((item) => item.status === status && item.seen > 0))
        return;
    }
    errors.push(`console: ${text}`);
  });
  page.on("pageerror", (error) => {
    if (isCancelledFetchPageError(error.message)) return;
    if (isUnloadNoise(page, error.message)) return;
    errors.push(`page: ${error.message}`);
  });
  page.on("request", (request: Request) => {
    urls.push(request.url());
    const body = request.postData();
    if (body) bodies.push(body);
  });
  page.on("requestfailed", (request) => {
    const failure = request.failure()?.errorText ?? "failed";
    if (isCancelledRequest(failure)) return;
    errors.push(`request: ${request.method()} ${request.url()} ${failure}`);
  });
  page.on("response", (response) => {
    const status = response.status();
    if (status < 400) return;
    const url = response.url();
    const match = expected.find(
      (item) => item.pattern.test(url) && item.status === status,
    );
    if (match) {
      match.seen += 1;
      return;
    }
    errors.push(`response: ${status} ${url}`);
  });
  return {
    errors,
    urls,
    bodies,
    expectNegative: (pattern, status) =>
      expected.push({ pattern, status, seen: 0 }),
  };
}

/**
 * Serve `interview.models` from a fixed list inside any tRPC batch, without
 * letting the server fetch the public catalog for it, and block any browser
 * request to a provider.
 */
async function mockProviders(context: BrowserContext, providerCalls: string[]) {
  await context.route(/openrouter\.ai/, (route) => {
    providerCalls.push(route.request().url());
    return route.fulfill({ status: 503, body: "blocked in prompt 61 e2e" });
  });
  await context.route(/\/api\/trpc\/[^?]*interview\.models/, async (route) => {
    // A navigation can cancel the batch while it is in flight; the page has
    // moved on, so there is nothing left to answer.
    await serveModels(route).catch(() => undefined);
  });
}

async function serveModels(route: import("@playwright/test").Route) {
  {
    const url = new URL(route.request().url());
    const paths = url.pathname.replace(/^\/api\/trpc\//, "").split(",");
    const models = { result: { data: MOCK_MODELS } };
    if (!url.searchParams.has("batch")) return route.fulfill({ json: models });
    const rawInput = url.searchParams.get("input");
    const input = rawInput
      ? (JSON.parse(rawInput) as Record<string, unknown>)
      : {};
    const rest = paths
      .map((path, index) => ({ path, index }))
      .filter((item) => item.path !== "interview.models");
    let restBodies: unknown[] = [];
    if (rest.length > 0) {
      const next = new URL(url);
      next.pathname = `/api/trpc/${rest.map((item) => item.path).join(",")}`;
      const nextInput: Record<string, unknown> = {};
      rest.forEach((item, index) => {
        if (item.index in input) nextInput[index] = input[item.index];
      });
      next.searchParams.set("input", JSON.stringify(nextInput));
      const response = await route.fetch({ url: next.toString() });
      restBodies = (await response.json()) as unknown[];
    }
    let cursor = 0;
    return route.fulfill({
      json: paths.map((path) =>
        path === "interview.models" ? models : restBodies[cursor++],
      ),
    });
  }
}

async function seed(context: BrowserContext, email: string) {
  expect(seedSecret, "E2E_SEED_SECRET is required").toBeTruthy();
  const response = await context.request.post("/api/test/seed-session", {
    headers: { "x-e2e-seed-secret": seedSecret as string },
    data: { email },
  });
  expect(response.ok()).toBe(true);
}

async function newContext(
  browser: import("@playwright/test").Browser,
  project: string,
  locale: Locale,
  label: string,
  options: Record<string, unknown> = {},
) {
  return browser.newContext({
    ...projectDevice(project),
    locale: locale === "ar" ? "ar-SA" : "en-US",
    reducedMotion: "reduce",
    extraHTTPHeaders: clientHeaders(`${project}-${locale}-${label}`),
    ...options,
  });
}

async function practiceMounted(page: Page) {
  await page.locator("[data-practice]").first().waitFor({ timeout: 60_000 });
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
    description: `${label}: ${result.violations.length} violations (${blocking.length} serious/critical), ${result.passes.length} passes`,
  });
  expect(blocking, `axe ${label}`).toEqual([]);
}

/** Answer the technical question on the landing page and submit it. */
async function answerOnLanding(page: Page, locale: Locale, answer: string) {
  const m = catalog(locale);
  await page.goto(`/${locale}`);
  await page.waitForLoadState("networkidle");
  const section = page.locator("#pk-landing-try");
  await section.scrollIntoViewIfNeeded();
  const field = section.getByLabel(m.landing.practice.try.label).first();
  await field.fill(answer);
  // Prompt 62 P1-3: members see "Continue practicing" instead.
  const submit = new RegExp(
    `^(${escapeRegExp(m.landing.practice.try.submit)}|${escapeRegExp(m.landing.practice.try.submitMember)})$`,
  );
  await section.getByRole("button", { name: submit }).first().click();
}

/**
 * Prompt 62 P1-4: the try-it widget reports a problem on the field's shared
 * reserved line (not an alert) and moves focus to the field, which reads
 * the message through aria-describedby.
 */
async function expectSaveFailed(section: Locator, m: Catalog) {
  const field = section.getByLabel(m.landing.practice.try.label).first();
  await expect(field).toBeFocused();
  await expect(field).toHaveAttribute("aria-invalid", "true");
  await expect(field).toHaveAccessibleDescription(
    new RegExp(escapeRegExp(m.landing.practice.try.saveFailed)),
  );
  await expect(
    section.getByText(m.landing.practice.try.saveFailed),
  ).toBeVisible();
}

function assertAnswerNeverSent(w: Watch, token: string) {
  const encoded = encodeURIComponent(token);
  for (const url of w.urls) {
    expect(url.includes(token) || url.includes(encoded), url).toBe(false);
  }
  for (const body of w.bodies) {
    expect(body.includes(token), "request body carries the answer").toBe(false);
  }
}

async function magicLink(
  page: Page,
  locale: Locale,
  email: string,
): Promise<{ next: string; verify: string }> {
  const m = catalog(locale);
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await dialog.getByLabel(m.account.signIn.emailLabel).fill(email);
  await dialog.getByRole("button", { name: m.account.signIn.submit }).click();
  await page.waitForURL("**/sign-in/sent**");
  await expect(
    page.getByRole("heading", { name: m.account.sent.title }),
  ).toBeVisible();
  const next = new URL(page.url()).searchParams.get("next") ?? "";
  expect(next).toMatch(
    new RegExp(`^/${locale}/member/interviews\\?mode=technical&draft=1$`),
  );
  const sql = postgres(databaseUrl as string, { max: 1, prepare: false });
  try {
    const token = await knownMagicLinkToken(sql, email);
    expect(token, "magic-link token row").toBeTruthy();
    return {
      next,
      verify: `/${locale}/sign-in/verify?token=${token}&next=${encodeURIComponent(next)}`,
    };
  } finally {
    await sql.end();
  }
}

async function confirmSignIn(page: Page, link: string) {
  await page.goto(link, { waitUntil: "commit" });
  await page.waitForURL("**/member/interviews?**");
  await practiceMounted(page);
}

async function expectRestored(page: Page, locale: Locale, answer: string) {
  const m = catalog(locale);
  const composer = page.locator("#practice-first-message");
  await expect(composer).toBeVisible();
  await expect(composer).toHaveValue(new RegExp(escapeRegExp(answer)));
  const status = page.locator("[data-practice-handoff-status]");
  await expect(status).toHaveText(m.practice.handoff.kept);
  await expect(page.getByText(m.practice.handoff.kept)).toHaveCount(1);
  // Restored straight away: no choice is offered when nothing was waiting.
  await expect(page.locator("[data-landing-draft]")).toHaveCount(0);
}

function escapeRegExp(text: string) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

async function handoffStorage(page: Page) {
  return page.evaluate(() => ({
    local: localStorage.getItem("prepkit.anon.v1.interviewDraft"),
    session: sessionStorage.getItem("prepkit.anon.v1.interviewDraft"),
  }));
}

// ── a. landing answer -> sign-in -> restored composer ───────────────────────

for (const locale of ["en", "ar"] as const) {
  test(`@prepkit-61-p1 ${locale} signed-out answer survives a same-tab magic link and refresh`, async ({
    browser,
  }, testInfo) => {
    test.setTimeout(180_000);
    const token = `P61-${randomUUID().slice(0, 8)}`;
    const answer =
      locale === "ar"
        ? `${token} سأستخدم جدول تجزئة\nثم أرجع الفهرسين «بسرعة» & <O(n)>`
        : `${token} I'd use a hash map\nthen return both indices «fast» & <O(n)>`;
    const context = await newContext(
      browser,
      testInfo.project.name,
      locale,
      "same-tab",
    );
    const providerCalls: string[] = [];
    await mockProviders(context, providerCalls);
    const page = await context.newPage();
    const w = watch(page);
    await answerOnLanding(page, locale, answer);
    const stored = await handoffStorage(page);
    expect(stored.local).toContain(token);
    expect(stored.session).toContain(token);
    const email = `p61-p1-same-${testInfo.project.name}-${locale}-${randomUUID().slice(0, 6)}@example.test`;
    const { verify } = await magicLink(page, locale, email);
    await confirmSignIn(page, verify);
    await expectRestored(page, locale, answer);
    // Cleared only after the restored text was saved in this tab.
    expect(await handoffStorage(page)).toEqual({ local: null, session: null });

    await page.reload();
    await practiceMounted(page);
    await expect(page.locator("#practice-first-message")).toHaveValue(
      new RegExp(escapeRegExp(answer)),
    );
    // Announced once: not again after a refresh.
    await expect(page.locator("[data-practice-handoff-status]")).toHaveText("");
    assertAnswerNeverSent(w, token);
    expect(providerCalls).toEqual([]);
    expect(w.errors).toEqual([]);
    await context.close();
  });
}

test("@prepkit-61-p1 en sign-in link opened in another tab restores the answer", async ({
  browser,
}, testInfo) => {
  test.setTimeout(180_000);
  const token = `P61-${randomUUID().slice(0, 8)}`;
  const answer = `${token} two pointers after sorting, then map back to indices`;
  const context = await newContext(
    browser,
    testInfo.project.name,
    "en",
    "cross-tab",
  );
  const providerCalls: string[] = [];
  await mockProviders(context, providerCalls);
  const first = await context.newPage();
  const w1 = watch(first);
  await answerOnLanding(first, "en", answer);
  const email = `p61-p1-tab-${testInfo.project.name}-${randomUUID().slice(0, 6)}@example.test`;
  const { verify } = await magicLink(first, "en", email);
  // The emailed link opens in a new tab of the same browser profile.
  const second = await context.newPage();
  const w2 = watch(second);
  await confirmSignIn(second, verify);
  await expectRestored(second, "en", answer);
  expect(await handoffStorage(second)).toMatchObject({ local: null });
  assertAnswerNeverSent(w1, token);
  assertAnswerNeverSent(w2, token);
  expect(providerCalls).toEqual([]);
  expect([...w1.errors, ...w2.errors]).toEqual([]);
  await context.close();
});

for (const locale of ["en", "ar"] as const) {
  test(`@prepkit-61-p1 ${locale} signed-in member goes straight to the restored composer; an existing draft gets a restore/keep choice`, async ({
    browser,
  }, testInfo) => {
    test.setTimeout(180_000);
    const m = catalog(locale);
    const context = await newContext(
      browser,
      testInfo.project.name,
      locale,
      "member",
    );
    const providerCalls: string[] = [];
    await mockProviders(context, providerCalls);
    await seed(
      context,
      `p61-p1-member-${testInfo.project.name}-${locale}-${randomUUID().slice(0, 6)}@example.test`,
    );
    const page = await context.newPage();
    const w = watch(page);
    const first = `P61-${randomUUID().slice(0, 8)} first answer`;
    await answerOnLanding(page, locale, first);
    await page.waitForURL("**/member/interviews?mode=technical&draft=1");
    await practiceMounted(page);
    await expectRestored(page, locale, first);

    // A second landing answer while this tab already holds practice work.
    const second = `P61-${randomUUID().slice(0, 8)} second answer`;
    await answerOnLanding(page, locale, second);
    await page.waitForURL("**/member/interviews?mode=technical&draft=1");
    await practiceMounted(page);
    const choice = page.locator("[data-landing-draft]");
    await expect(choice).toBeVisible();
    await expect(choice).toContainText(m.practice.handoff.conflict);
    await expect(choice.locator("blockquote")).toHaveText(second);
    // Existing work is untouched until the member decides.
    await expect(page.locator("#practice-first-message")).toHaveValue(
      new RegExp(escapeRegExp(first)),
    );
    await axe(page, `${locale} practice restore choice`);
    await choice.getByRole("button", { name: m.practice.handoff.keep }).click();
    await expect(choice).toHaveCount(0);
    await expect(page.locator("#practice-first-message")).toHaveValue(
      new RegExp(escapeRegExp(first)),
    );
    expect((await handoffStorage(page)).local).toBeNull();

    // Third answer: this time take the landing answer.
    const third = `P61-${randomUUID().slice(0, 8)} third answer`;
    await answerOnLanding(page, locale, third);
    await page.waitForURL("**/member/interviews?mode=technical&draft=1");
    await practiceMounted(page);
    await page
      .locator("[data-landing-draft]")
      .getByRole("button", { name: m.practice.handoff.use })
      .click();
    await expect(page.locator("#practice-first-message")).toHaveValue(
      new RegExp(escapeRegExp(third)),
    );
    await expect(page.locator("#practice-first-message")).not.toHaveValue(
      new RegExp(escapeRegExp(first)),
    );
    for (const token of [first, second, third])
      assertAnswerNeverSent(w, token.split(" ")[0] as string);
    expect(providerCalls).toEqual([]);
    expect(w.errors).toEqual([]);
    await context.close();
  });
}

test("@prepkit-61-p1 en blocked storage: honest message, no redirect, answer kept in this tab", async ({
  browser,
}, testInfo) => {
  test.setTimeout(180_000);
  const m = catalog("en");
  const token = `P61-${randomUUID().slice(0, 8)}`;
  const answer = `${token} blocked storage answer`;
  const context = await newContext(
    browser,
    testInfo.project.name,
    "en",
    "blocked",
  );
  const providerCalls: string[] = [];
  await mockProviders(context, providerCalls);
  await context.addInitScript(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException("blocked by test", "SecurityError");
    };
  });
  // Signed out: the save fails, the visitor stays on the landing page.
  const page = await context.newPage();
  const w = watch(page);
  await answerOnLanding(page, "en", answer);
  const section = page.locator("#pk-landing-try");
  await expectSaveFailed(section, m);
  await page.waitForTimeout(1_000);
  expect(new URL(page.url()).pathname).toBe("/en");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(
    section.getByLabel(m.landing.practice.try.label).first(),
  ).toHaveValue(answer);
  // "Continue anyway" opens sign-in in place; the text stays.
  await section
    .getByRole("button", { name: m.landing.practice.try.continue })
    .first()
    .click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(
    section.getByLabel(m.landing.practice.try.label).first(),
  ).toHaveValue(answer);

  // Signed in with blocked storage: the page-memory copy reaches practice
  // and the composer explains it will not survive a refresh.
  await seed(
    context,
    `p61-p1-blocked-${testInfo.project.name}-${randomUUID().slice(0, 6)}@example.test`,
  );
  await answerOnLanding(page, "en", answer);
  await expectSaveFailed(section, m);
  expect(new URL(page.url()).pathname).toBe("/en");
  await section
    .getByRole("button", { name: m.landing.practice.try.continue })
    .first()
    .click();
  await page.waitForURL("**/member/interviews?mode=technical&draft=1");
  await practiceMounted(page);
  await expect(page.locator("#practice-first-message")).toHaveValue(
    new RegExp(escapeRegExp(answer)),
  );
  await expect(page.getByText(m.practice.handoff.storageBlocked)).toBeVisible();
  assertAnswerNeverSent(w, token);
  expect(providerCalls).toEqual([]);
  expect(w.errors).toEqual([]);
  await context.close();
});

// ── b. sample report ────────────────────────────────────────────────────────

for (const locale of ["en", "ar"] as const) {
  test(`@prepkit-61-p1 ${locale} sample report opens signed out without provider or interview calls`, async ({
    browser,
  }, testInfo) => {
    const m = catalog(locale);
    const context = await newContext(
      browser,
      testInfo.project.name,
      locale,
      "sample",
    );
    const providerCalls: string[] = [];
    await mockProviders(context, providerCalls);
    const page = await context.newPage();
    const w = watch(page);
    await page.goto(`/${locale}`);
    await page.waitForLoadState("networkidle");
    const section = page.locator("#pk-landing-try");
    const field = section.getByLabel(m.landing.practice.try.label).first();
    const draft = "visitor draft that must not change";
    await field.fill(draft);
    const open = section.getByRole("button", {
      name: new RegExp(escapeRegExp(m.landing.sampleReport.open)),
    });
    await expect(open.first()).toContainText(m.landing.demo.label);
    await open.first().click();
    await expect(open.first()).toHaveAttribute("aria-expanded", "true");
    const report = section.locator("[data-sample-report]").first();
    await expect(report).toBeVisible();
    await expect(report).toContainText(m.landing.demo.label);
    await expect(report).toContainText(m.landing.sampleReport.notYours);
    await expect(field).toHaveValue(draft);
    expect(await handoffStorage(page)).toEqual({ local: null, session: null });
    await axe(page, `${locale} landing with sample report open`);
    expect(providerCalls).toEqual([]);
    expect(
      w.urls.filter((url) => /\/api\/trpc\/[^?]*interview/.test(url)),
    ).toEqual([]);
    expect(w.urls.filter((url) => /openrouter\.ai/.test(url))).toEqual([]);
    expect(w.errors).toEqual([]);
    await context.close();
  });
}

// ── d. founder ──────────────────────────────────────────────────────────────

for (const locale of ["en", "ar"] as const) {
  test(`@prepkit-61-p1 ${locale} founder section shows the real name and local avatar`, async ({
    browser,
  }, testInfo) => {
    const context = await newContext(
      browser,
      testInfo.project.name,
      locale,
      "founder",
    );
    const page = await context.newPage();
    const w = watch(page);
    await page.goto(`/${locale}`);
    const founder = page.locator("#pk-landing-founder");
    await founder.scrollIntoViewIfNeeded();
    await expect(founder).toContainText("Selmi Abderrahim");
    await expect(founder).not.toContainText(/TODO/);
    const image = founder.locator("img");
    await expect(image).toHaveCount(1);
    const src = (await image.getAttribute("src")) ?? "";
    expect(src).toMatch(
      /images%2Ffounder%2Fselmi-abderrahim\.jpg|\/images\/founder\/selmi-abderrahim\.jpg/,
    );
    expect(src).not.toMatch(/githubusercontent|^https?:\/\/(?!localhost)/);
    await expect
      .poll(() =>
        image.evaluate(
          (img: HTMLImageElement) => img.complete && img.naturalWidth > 0,
        ),
      )
      .toBe(true);
    await expect(
      founder.locator("text=?").filter({ hasText: /^\?$/ }),
    ).toHaveCount(0);
    const links = founder.getByRole("link");
    expect(await links.count()).toBeGreaterThanOrEqual(3);
    for (let index = 0; index < (await links.count()); index += 1) {
      const name = await links.nth(index).evaluate((el) => {
        const text = (el as HTMLElement).innerText.trim();
        return el.getAttribute("aria-label") ?? text;
      });
      expect(name.length, `founder link ${index} name`).toBeGreaterThan(0);
    }
    await expect(founder.getByRole("link", { name: /GitHub/ })).toHaveAttribute(
      "href",
      "https://github.com/SelmiAbderrahim",
    );
    expect(w.errors).toEqual([]);
    await context.close();
  });
}

// ── c. roadmaps ─────────────────────────────────────────────────────────────

for (const locale of ["en", "ar"] as const) {
  test(`@prepkit-61-p1 ${locale} roadmap index, search kind and fallback page render signed out`, async ({
    browser,
  }, testInfo) => {
    const m = catalog(locale);
    const context = await newContext(
      browser,
      testInfo.project.name,
      locale,
      "roadmap-public",
    );
    const page = await context.newPage();
    const w = watch(page);
    const index = await page.goto(`/${locale}/roadmaps`);
    expect(index?.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      m.roadmaps.heading,
    );
    const cards = page.locator("main article");
    await expect(cards).toHaveCount(1);
    await expect(
      cards.first().getByRole("button", { name: /.+/ }).first(),
    ).toBeVisible();
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      "href",
      new RegExp(`/${locale}/roadmaps$`),
    );
    await axe(page, `${locale} /roadmaps`);
    const href = await cards.first().locator("h2 a").getAttribute("href");
    expect(href).toBe(`/${locale}${ROADMAP_ROLE_PATH}`);

    const detail = await page.goto(`/${locale}${ROADMAP_ROLE_PATH}`);
    expect(detail?.status()).toBe(200);
    // Prompt 66: steps are timeline cards; step 1 is open on first load.
    await expect(page.locator("main [data-mark-step]").first()).toBeVisible();
    await axe(page, `${locale} roadmap role page`);

    // The roadmap's own slug resolves (fallback detail) instead of 404.
    const self = await page.goto(`/${locale}${ROADMAP_SELF_PATH}`);
    expect(self?.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.locator("main [data-mark-step]").first()).toBeVisible();
    await axe(page, `${locale} roadmap fallback page`);

    const kind = await page.goto(`/${locale}/search?kind=roadmap`);
    expect(kind?.status()).toBe(200);
    const roadmapLinks = page.locator(`main a[href^="/${locale}/roadmaps/"]`);
    expect(await roadmapLinks.count()).toBeGreaterThan(0);
    await axe(page, `${locale} /search?kind=roadmap`);

    await page.goto(`/${locale}/search?q=roadmap`);
    await expect(page.locator("#pk-roadmap-matches")).toBeVisible();
    const matchHref = await page
      .locator("section[aria-labelledby=pk-roadmap-matches] h3 a")
      .first()
      .getAttribute("href");
    const resolved = await page.request.get(matchHref ?? "");
    expect(resolved.status(), `${matchHref}`).toBe(200);
    expect(w.errors).toEqual([]);
    await context.close();
  });
}

test("@prepkit-61-p1 en member saves and tracks a roadmap, and progress past 25 steps persists", async ({
  browser,
}, testInfo) => {
  test.setTimeout(300_000);
  const context = await newContext(
    browser,
    testInfo.project.name,
    "en",
    "roadmap-member",
  );
  const capEmail = `p61-p1-cap-${testInfo.project.name}-${randomUUID().slice(0, 6)}@example.test`;
  await seed(context, capEmail);
  const page = await context.newPage();
  const w = watch(page);

  // Save from the index.
  await page.goto("/en/roadmaps");
  await page.waitForLoadState("networkidle");
  const save = page.locator("main article button[aria-pressed]").first();
  await expect(save).toBeEnabled();
  // The pressed state is optimistic; wait for the server before leaving.
  const saved = page.waitForResponse(
    (r) => r.url().includes("roadmaps.toggleFavorite") && r.ok(),
  );
  await save.click();
  await saved;
  await expect(save).toHaveAttribute("aria-pressed", "true");

  // Track on the role page; the first step persists across a refresh.
  await page.goto(`/en${ROADMAP_ROLE_PATH}`);
  await page.waitForLoadState("networkidle");
  // Prompt 66: each step is a timeline card with a "Mark as done" button.
  const rows = page.locator("main [data-timeline-step]");
  const total = await rows.count();
  expect(total, "fixture roadmap nodes").toBeGreaterThanOrEqual(26);
  const ids = (await rows.evaluateAll((items) =>
    items.map((item) => item.getAttribute("data-timeline-step")),
  )) as string[];
  const firstId = ids[0] as string;
  const firstTitle =
    (await stepHeader(page, firstId).textContent())?.trim() ?? "";
  const savedFirst = page.waitForResponse(
    (r) => r.url().includes("roadmaps.setNodeComplete") && r.ok(),
  );
  await pressMark(page, firstId);
  await savedFirst;
  await expectDone(page, firstId);
  await page.reload();
  await page.waitForLoadState("networkidle");
  await expectDone(page, firstId);

  // Progress shows it; Saved links back to a page that exists.
  await page.goto("/en/member/progress");
  await expect(page.locator("main")).toContainText(
    /1 of \d+|1\s*\/\s*\d+|\b1\b/,
  );
  const progressLink = page.locator('main a[href^="/en/roadmaps/"]').first();
  await expect(progressLink).toBeVisible();
  const progressHref = (await progressLink.getAttribute("href")) ?? "";
  expect((await page.request.get(progressHref)).status(), progressHref).toBe(
    200,
  );
  await page.goto("/en/member/saved?type=roadmap");
  // Prompt 62 P2-3: every Saved tab is in the page and switches on the
  // client, so only the Roadmaps panel's link is visible.
  const savedLink = page
    .locator('main a[href^="/en/roadmaps/"]')
    .filter({ visible: true })
    .first();
  await expect(savedLink).toBeVisible();
  const savedHref = (await savedLink.getAttribute("href")) ?? "";
  await savedLink.click();
  await page.waitForURL(`**${savedHref}`);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  expect((await page.request.get(savedHref)).status(), savedHref).toBe(200);
  await axe(page, "en saved roadmap destination");
  await page.goto("/en/member/progress");
  await axe(page, "en member progress");
  await page.goto("/en/member/saved");
  await axe(page, "en member saved");

  // Complete 26 steps; there is no tracking limit.
  await page.goto(`/en${ROADMAP_ROLE_PATH}`);
  await page.waitForLoadState("networkidle");
  for (const id of ids.slice(1, 26)) {
    // The done state is optimistic; each step must reach the server.
    const saved = page.waitForResponse(
      (r) => r.url().includes("roadmaps.setNodeComplete") && r.ok(),
    );
    await pressMark(page, id);
    await saved;
    await expectDone(page, id);
  }
  await axe(page, "en roadmap with 26 steps done");

  // The server holds all 26 completed steps.
  const sql = postgres(databaseUrl as string, { max: 1, prepare: false });
  try {
    const [stored] = await sql<{ completed: number }[]>`
      select coalesce(sum(cardinality(p.completed_node_ids)), 0)::int as completed
        from prepkit_roadmap_progress p
        join users u on u.id = p.user_id
       where u.email = ${capEmail}`;
    expect(stored?.completed, "completed steps stored").toBe(26);
  } finally {
    await sql.end({ timeout: 5 });
  }

  await page.reload();
  await page.waitForLoadState("networkidle");
  // The member's progress arrives after hydration; on a loaded host WebKit
  // can still be applying it when the network goes idle, so wait for it.
  await expect(
    page.locator('main [data-timeline-step][data-status="done"]'),
  ).toHaveCount(26, { timeout: 30_000 });
  expect(await page.locator("main [data-timeline-step]").count()).toBe(total);
  expect(firstTitle.length).toBeGreaterThan(0);
  expect(w.errors).toEqual([]);
  await context.close();
});

// ── axe on member surfaces and the practice page in Arabic ──────────────────

test("@prepkit-61-p1 ar member progress, saved and roadmap index pass axe", async ({
  browser,
}, testInfo) => {
  const context = await newContext(
    browser,
    testInfo.project.name,
    "ar",
    "axe-member",
  );
  await seed(
    context,
    `p61-p1-axe-${testInfo.project.name}-${randomUUID().slice(0, 6)}@example.test`,
  );
  const page = await context.newPage();
  const w = watch(page);
  for (const path of [
    "/ar/member/progress",
    "/ar/member/saved",
    "/ar/roadmaps",
  ]) {
    const response = await page.goto(path);
    expect(response?.status(), path).toBe(200);
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await axe(page, path);
  }
  expect(w.errors).toEqual([]);
  await context.close();
});
