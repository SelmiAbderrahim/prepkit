import { randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";

import AxeBuilder from "@axe-core/playwright";
import {
  type BrowserContext,
  type Page,
  type Request,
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

/**
 * Prompt 62 Phase 4 browser gate for the practice wizard
 * (`/member/interviews`):
 *
 * - Homepage try-it -> the wizard's four steps -> a recorded OpenRouter
 *   turn. The company AI policy shows inline under Target company and as a
 *   compact line on Review; Next/Back bring the wizard top into view and
 *   focus the step heading; the key link sits beside the key field.
 * - "Random question" selects the pick in the catalog, opens its page,
 *   scrolls it into view and focuses it; the title search narrows the list.
 * - Refresh and a plain return restore the non-secret setup; the key is
 *   memory-only and never reaches a URL, storage, cookie or PrepKit request.
 *
 * Every browser call to openrouter.ai is answered by a recorded-shape stub;
 * nothing reaches the provider. `interview.models` is served from ids that
 * the public OpenRouter catalog lists, because session creation re-checks the
 * id on the server against that public catalog (no key, no charge). Keys are
 * synthetic `sk-or-v1-` + random hex; accounts are `@example.test`. Needs
 * E2E_SEED_SECRET and an app database with approved technical catalog
 * questions and the seeded company policies.
 */

type Catalog = Record<string, any>;

const seedSecret = process.env.E2E_SEED_SECRET;
const PROVIDER_URL = "https://openrouter.ai/api/v1/chat/completions";
const KEY_TEST_PROMPT = "Reply with the single word OK.";
const MODEL_DEFAULT = "openai/gpt-6-luna";
const LABEL_DEFAULT = "OpenAI: GPT-6 Luna";
const MOCK_MODELS = {
  models: [
    {
      id: MODEL_DEFAULT,
      label: LABEL_DEFAULT,
      inputPricePer1k: "0.0001",
      outputPricePer1k: "0.0005",
      contextLength: 400000,
      outputLimit: "max_tokens",
      recommended: true,
      rank: 1,
    },
  ],
  stale: false,
  fetchedAt: "2026-10-06T00:00:00.000Z",
};

function catalog(): Catalog {
  return JSON.parse(readFileSync("messages/en.json", "utf8")).prepkit;
}

function projectDevice(name: string) {
  if (name === "mobile") return devices["iPhone 15"];
  return name === "webkit"
    ? devices["Desktop Safari"]
    : { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 } };
}

function clientHeaders(seedText: string) {
  let hash = 0;
  for (const char of seedText) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  const address = `192.0.2.${10 + (hash % 240)}`;
  return { "x-real-ip": address, "x-forwarded-for": address };
}

function syntheticKey() {
  return `sk-or-v1-${randomBytes(32).toString("hex")}`;
}

function escapeRegExp(text: string) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// ── diagnostics ─────────────────────────────────────────────────────────────

function watch(page: Page) {
  const errors: string[] = [];
  trackUnload(page);
  page.on("console", (message) => {
    if (message.type() !== "error") return;
    const text = message.text();
    if (isCancelledPrefetchConsole(text) || isUnloadNoise(page, text)) return;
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
    errors.push(`request: ${request.method()} ${request.url()} ${failure}`);
  });
  page.on("response", (response) => {
    if (response.status() >= 400)
      errors.push(`response: ${response.status()} ${response.url()}`);
  });
  return errors;
}

type Traffic = { method: string; url: string; body: string; headers: string };
function recordTraffic(context: BrowserContext): Traffic[] {
  const traffic: Traffic[] = [];
  context.on("request", (request: Request) => {
    traffic.push({
      method: request.method(),
      url: request.url(),
      body: request.postData() ?? "",
      headers: JSON.stringify(request.headers()),
    });
  });
  return traffic;
}

/** The key goes to the pinned OpenRouter path only, in Authorization. */
function assertKeyOnlyToProvider(traffic: Traffic[], key: string) {
  const secrets = [key, key.slice("sk-or-v1-".length)];
  for (const item of traffic) {
    const text = `${item.url}\n${item.body}\n${item.headers}`;
    const leaked = secrets.some(
      (secret) =>
        text.includes(secret) || text.includes(encodeURIComponent(secret)),
    );
    if (
      new URL(item.url).host === "openrouter.ai" &&
      item.method !== "OPTIONS"
    ) {
      expect(item.url).toBe(PROVIDER_URL);
      expect(
        secrets.some((s) => item.body.includes(s) || item.url.includes(s)),
      ).toBe(false);
      continue;
    }
    expect(leaked, `key sent to ${item.url}`).toBe(false);
  }
}

/** No key in the URL, history entry, either storage area or a cookie. */
async function assertKeyNotStored(
  page: Page,
  context: BrowserContext,
  key: string,
) {
  const state = await page.evaluate(() => ({
    local: Object.entries(localStorage),
    session: Object.entries(sessionStorage),
    cookie: document.cookie,
    href: location.href,
  }));
  const text = JSON.stringify({ state, cookies: await context.cookies() });
  expect(text.includes(key), "key in storage, cookies or URL").toBe(false);
  expect(text.includes(key.slice("sk-or-v1-".length))).toBe(false);
}

// ── stubs and accounts ──────────────────────────────────────────────────────

function sse(text: string) {
  return `data: ${JSON.stringify({ id: "recorded", object: "chat.completion.chunk", created: 0, model: "recorded/text", choices: [{ index: 0, delta: { role: "assistant", content: text }, finish_reason: null }] })}\n\ndata: ${JSON.stringify({ id: "recorded", object: "chat.completion.chunk", created: 0, model: "recorded/text", choices: [{ index: 0, delta: {}, finish_reason: "stop" }], usage: { prompt_tokens: 12, completion_tokens: 8, total_tokens: 20 } })}\n\ndata: [DONE]\n\n`;
}

function completion(content: string) {
  return JSON.stringify({
    id: "recorded",
    object: "chat.completion",
    created: 0,
    model: "recorded/text",
    choices: [
      {
        index: 0,
        message: { role: "assistant", content },
        finish_reason: "stop",
      },
    ],
    usage: { prompt_tokens: 12, completion_tokens: 1, total_tokens: 13 },
  });
}

async function stubProvider(context: BrowserContext, reply: string) {
  const calls: string[] = [];
  await context.route(/^https:\/\/openrouter\.ai\//, async (route) => {
    const request = route.request();
    if (request.url() !== PROVIDER_URL)
      return route.fulfill({ status: 404, body: "unexpected path" });
    const body = (request.postDataJSON() ?? {}) as {
      stream?: boolean;
      max_tokens?: number;
      messages?: { content: unknown }[];
    };
    const isTest =
      !body.stream &&
      body.max_tokens === 1 &&
      (body.messages ?? []).some((m) => m.content === KEY_TEST_PROMPT);
    calls.push(body.stream ? "turn" : isTest ? "test" : "report");
    if (body.stream)
      return route.fulfill({
        status: 200,
        contentType: "text/event-stream",
        body: sse(reply),
      });
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: completion("OK"),
    });
  });
  return calls;
}

/** Serve `interview.models` (alone or inside a batch) from MOCK_MODELS. */
async function stubModels(context: BrowserContext) {
  await context.route(/\/api\/trpc\/[^?]*interview\.models/, async (route) => {
    const url = new URL(route.request().url());
    const paths = url.pathname.replace(/^\/api\/trpc\//, "").split(",");
    const models = { result: { data: MOCK_MODELS } };
    if (!url.searchParams.has("batch"))
      return route.fulfill({ status: 200, json: models });
    const input = JSON.parse(url.searchParams.get("input") ?? "{}") as Record<
      string,
      unknown
    >;
    const rest = paths
      .map((path, index) => ({ path, index }))
      .filter((item) => item.path !== "interview.models");
    let bodies: unknown[] = [];
    if (rest.length) {
      const next = new URL(url);
      next.pathname = `/api/trpc/${rest.map((item) => item.path).join(",")}`;
      const nextInput: Record<string, unknown> = {};
      rest.forEach((item, index) => {
        if (item.index in input) nextInput[index] = input[item.index];
      });
      next.searchParams.set("input", JSON.stringify(nextInput));
      bodies = (await (
        await route.fetch({ url: next.toString() })
      ).json()) as unknown[];
    }
    let cursor = 0;
    return route.fulfill({
      status: 200,
      json: paths.map((path) =>
        path === "interview.models" ? models : bodies[cursor++],
      ),
    });
  });
}

async function memberContext(
  browser: import("@playwright/test").Browser,
  project: string,
  label: string,
) {
  const context = await browser.newContext({
    ...projectDevice(project),
    locale: "en-US",
    reducedMotion: "reduce",
    extraHTTPHeaders: clientHeaders(`p62w-${project}-${label}`),
  });
  context.setDefaultNavigationTimeout(90_000);
  context.setDefaultTimeout(60_000);
  expect(seedSecret, "E2E_SEED_SECRET is required").toBeTruthy();
  const response = await context.request.post("/api/test/seed-session", {
    headers: { "x-e2e-seed-secret": seedSecret as string },
    data: {
      email: `p62w-${label}-${project}-${randomUUID().slice(0, 8)}@example.test`,
    },
  });
  expect(response.ok()).toBe(true);
  return context;
}

// ── wizard helpers ──────────────────────────────────────────────────────────

async function axe(page: Page, label: string) {
  const result = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  const blocking = result.violations
    .filter((item) => item.impact === "serious" || item.impact === "critical")
    .map((item) => ({
      id: item.id,
      nodes: item.nodes.slice(0, 5).map((node) => node.target.join(" ")),
    }));
  expect(blocking, `axe ${label}`).toEqual([]);
}

function step(
  page: Page,
  name: "question" | "settings" | "connect" | "review",
) {
  return page.locator(`[data-practice-step="${name}"]`);
}

async function practiceMounted(page: Page) {
  await page
    .locator("[data-practice-setup]")
    .first()
    .waitFor({ timeout: 90_000 });
}

/** P1-8: the wizard top is on screen and the step heading has focus. */
async function expectStepInView(
  page: Page,
  name: "question" | "settings" | "connect" | "review",
) {
  const heading = step(page, name).locator("h3").first();
  await expect(heading).toBeFocused();
  await expect
    .poll(async () => {
      const box = await page.locator("[data-practice-wizard]").boundingBox();
      return box
        ? box.y >= -1 && box.y < (page.viewportSize()?.height ?? 0)
        : false;
    })
    .toBe(true);
}

async function openCatalog(page: Page, m: Catalog) {
  const radio = page.getByRole("radio", {
    name: m.practice.setupFlow.source.catalog,
  });
  if (!(await radio.isVisible()))
    await step(page, "question")
      .locator("summary")
      .filter({ hasText: m.practice.setupFlow.source.legend })
      .click();
  await radio.check();
  await expect(page.locator("[data-practice-question-picker]")).toBeVisible();
}

// ── cases ───────────────────────────────────────────────────────────────────

test.describe("@prepkit-62-p4 practice wizard", () => {
  test("homepage try-it -> all four steps -> recorded OpenRouter turn", async ({
    browser,
  }, testInfo) => {
    test.setTimeout(240_000);
    const m = catalog();
    const context = await memberContext(browser, testInfo.project.name, "flow");
    const traffic = recordTraffic(context);
    const reply = "What trade-offs did you weigh?";
    const calls = await stubProvider(context, reply);
    await stubModels(context);
    const page = await context.newPage();
    const errors = watch(page);
    const key = syntheticKey();

    // Homepage try-it, signed in: straight to the restored composer.
    const answer = `P62W-${randomUUID().slice(0, 8)} I would use a hash map.`;
    await page.goto("/en");
    await page.waitForLoadState("networkidle");
    const tryIt = page.locator("#pk-landing-try");
    await tryIt.scrollIntoViewIfNeeded();
    await tryIt.getByLabel(m.landing.practice.try.label).first().fill(answer);
    await tryIt
      .getByRole("button", { name: m.landing.practice.try.submitMember })
      .first()
      .click();
    await page.waitForURL("**/member/interviews?mode=technical&draft=1");
    await practiceMounted(page);
    await expect(page.locator("#practice-first-message")).toHaveValue(
      new RegExp(escapeRegExp(answer)),
    );

    // P1-10: one notice region; the wizard stays above the fold.
    await expect(page.locator("[data-pk-notice-area]")).toHaveCount(1);
    const wizard = page.locator("[data-practice-wizard]");
    const viewport = page.viewportSize()?.height ?? 800;
    // The above-the-fold budget is the 1280x800 desktop viewport.
    if (testInfo.project.name === "chromium")
      expect((await wizard.boundingBox())?.y ?? viewport).toBeLessThan(
        viewport,
      );

    // Step 1, P1-16: progress counts completed steps.
    await expect(page.locator("[data-practice-progress]")).toHaveAttribute(
      "data-practice-progress",
      "0",
    );
    if (testInfo.project.name === "mobile") {
      // P2-15: compact header, no vertical stepper, padding = bar height.
      await expect(page.locator("[data-practice-step-compact]")).toHaveText(
        /^Step 1 of 4 · /,
      );
      await expect(
        page.getByRole("list", { name: m.practice.setupFlow.stepsLabel }),
      ).toBeHidden();
      const padding = await wizard.evaluate((node) => ({
        bar: (node.querySelector("[data-practice-actions]") as HTMLElement)
          .offsetHeight,
        variable: getComputedStyle(node).getPropertyValue(
          "--pk-practice-actions-height",
        ),
      }));
      expect(padding.variable.trim()).toBe(`${padding.bar}px`);
    }
    await page
      .getByRole("button", { name: m.practice.setupFlow.next.question })
      .click();
    await expectStepInView(page, "settings");

    // Step 2: company policy inline (P1-9) and pressed chips (P1-17).
    const wizardTop = (await wizard.boundingBox())?.y;
    const company = page.getByRole("combobox", { name: m.practice.company });
    await company.click();
    const firstCompany = page.getByRole("option").first();
    const companyName =
      (await firstCompany.locator("bdi").textContent())?.trim() ?? "";
    await firstCompany.click();
    const policy = page.locator('[data-practice-policy="inline"]');
    await expect(policy).toBeVisible();
    await expect(policy).toContainText(m.interview.recruiterNotice);
    await expect(policy.locator("[data-practice-policy-meta]")).toContainText(
      /Source dated [A-Z][a-z]{2} \d{1,2}, \d{4}|The source has no date/,
    );
    expect((await wizard.boundingBox())?.y).toBe(wizardTop);
    await axe(page, "settings with policy");
    const chip = page.getByRole("button", {
      name: m.practice.wizard.roles.backend,
    });
    await chip.click();
    await expect(chip).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByLabel(m.practice.role)).toHaveAttribute(
      "placeholder",
      m.practice.wizard.rolePlaceholder,
    );
    await page
      .getByRole("button", { name: m.practice.setupFlow.next.settings })
      .click();
    await expectStepInView(page, "connect");

    // Step 3: OpenRouter only (P1-11), key link and guidance (P1-12),
    // reasons on Test/Clear (P1-13), the model stays visible (P1-14).
    await expect(page.locator("[data-practice-provider-current]")).toHaveCount(
      1,
    );
    await expect(page.locator("[data-practice-provider-more]")).toHaveText(
      m.practice.providerPicker.comingSoonMore,
    );
    const keyLink = page.locator("[data-practice-key-link]");
    await expect(keyLink).toHaveAttribute("href", "https://openrouter.ai/keys");
    await expect(keyLink).toHaveAttribute("target", "_blank");
    const field = page.locator("#practice-secret");
    await expect(field).toHaveAttribute(
      "placeholder",
      m.practice.key.placeholder,
    );
    await expect(page.getByText(m.practice.key.reasons.noKey)).toBeVisible();
    // Prompt 70 P2-4: one reason line covers both Test and Clear.
    await expect(
      page.getByText(m.practice.key.reasons.noKeyToClear),
    ).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: m.practice.clearKey, exact: true }),
    ).toHaveAccessibleDescription(m.practice.key.reasons.noKey);
    const model = page.getByRole("combobox", { name: m.practice.model });
    await expect(model).toHaveValue(LABEL_DEFAULT, { timeout: 30_000 });
    await model.click();
    await expect(model).toHaveValue(LABEL_DEFAULT);
    await expect(page.getByRole("option").first()).toContainText(
      "per 1M tokens",
    );
    await page.keyboard.press("Escape");
    await axe(page, "connect");
    await field.fill(key);
    await page.getByRole("button", { name: m.practice.key.test }).click();
    await expect(page.locator("[data-practice-key-outcome]")).toHaveText(
      m.practice.key.outcomes.success,
    );
    await page
      .getByRole("button", { name: m.practice.wizard.nextReview })
      .click();
    await expectStepInView(page, "review");

    // Step 4: compact policy summary on Review (P1-9), then Start.
    const summary = page.getByRole("region", {
      name: m.practice.setupFlow.summaryTitle,
    });
    await expect(summary).toContainText(companyName);
    await expect(
      summary.locator('[data-practice-policy="compact"]'),
    ).toContainText(m.interview.recruiterNotice);
    await axe(page, "review");
    await page.getByRole("button", { name: m.practice.start }).click();
    const composer = page.getByLabel(m.practice.answer);
    await expect(composer).toBeVisible({ timeout: 60_000 });
    await expect(composer).toHaveValue(new RegExp(escapeRegExp(answer)));
    await page.getByRole("button", { name: m.practice.send }).click();
    await expect(page.getByRole("log")).toContainText(reply, {
      timeout: 60_000,
    });
    // In a session the policy moves into the notice area, not dismissible.
    await expect(
      page.locator('[data-notice-id="practice-company-policy"]'),
    ).toContainText(m.interview.recruiterNotice);

    expect(calls).toEqual(["test", "turn"]);
    assertKeyOnlyToProvider(traffic, key);
    await assertKeyNotStored(page, context, key);
    expect(errors).toEqual([]);
    await context.close();
  });

  test("Random question selects, pages to, scrolls to and focuses the pick; search narrows the list", async ({
    browser,
  }, testInfo) => {
    test.setTimeout(180_000);
    const m = catalog();
    const context = await memberContext(
      browser,
      testInfo.project.name,
      "random",
    );
    await stubModels(context);
    const page = await context.newPage();
    const errors = watch(page);
    await page.goto("/en/member/interviews");
    await practiceMounted(page);
    await openCatalog(page, m);
    const picker = page.locator("[data-practice-question-picker]");
    await expect(picker.getByRole("radio").first()).toBeVisible({
      timeout: 30_000,
    });

    await picker
      .getByRole("button", { name: m.practice.setupFlow.picker.random })
      .click();
    const picked = picker.locator("[data-practice-random-picked] bdi");
    await expect(picked).toBeVisible({ timeout: 30_000 });
    const title = (await picked.textContent()) ?? "";
    const radio = picker.getByRole("radio", {
      name: new RegExp(`^${escapeRegExp(title)}`),
    });
    await expect(radio).toBeChecked();
    await expect(radio).toBeFocused();
    await expect(radio).toBeInViewport();
    // Shown once: no separate "Question:" line while the radio is listed.
    await expect(page.locator("[data-practice-question]")).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: m.practice.setupFlow.next.question }),
    ).toBeEnabled();

    // The title search narrows the list and keeps the choice.
    const words = title.split(/\s+/).filter((word) => word.length > 3);
    const query = words[0] ?? title.slice(0, 4);
    await picker
      .getByRole("searchbox", { name: m.practice.setupFlow.picker.search })
      .fill(query);
    await expect
      .poll(async () =>
        // Native radios have no text of their own; read their labels.
        (
          await picker
            .getByRole("radio")
            .evaluateAll((radios) =>
              radios.map(
                (radio) =>
                  (radio as HTMLInputElement).labels?.[0]?.textContent ?? "",
              ),
            )
        ).every((text) => text.toLowerCase().includes(query.toLowerCase())),
      )
      .toBe(true);
    await expect(radio).toBeChecked();
    expect(errors).toEqual([]);
    await context.close();
  });

  test("refresh and a plain return restore the non-secret setup; the key stays memory-only", async ({
    browser,
  }, testInfo) => {
    test.setTimeout(180_000);
    const m = catalog();
    const context = await memberContext(
      browser,
      testInfo.project.name,
      "restore",
    );
    const traffic = recordTraffic(context);
    await stubProvider(context, "Unused");
    await stubModels(context);
    const page = await context.newPage();
    const errors = watch(page);
    const key = syntheticKey();
    // Opened with an intent (?mode=behavioral); the member picks another mode.
    await page.goto("/en/member/interviews?mode=behavioral");
    await practiceMounted(page);
    await step(page, "question")
      .getByRole("radio", {
        name: m.interview.modes.system_design,
        exact: true,
      })
      .check({ force: true });
    await page
      .getByRole("button", { name: m.practice.setupFlow.next.question })
      .click();
    await page.getByLabel(m.practice.role).fill("Staff engineer");
    await page
      .getByRole("button", { name: m.practice.setupFlow.next.settings })
      .click();
    await expect(step(page, "connect")).toBeVisible();
    await page.locator("#practice-secret").fill(key);
    await assertKeyNotStored(page, context, key);

    for (const reopen of ["reload", "return"] as const) {
      if (reopen === "reload") await page.reload();
      else {
        await page.goto("/en/member");
        await page.goto("/en/member/interviews");
      }
      await practiceMounted(page);
      await expect(step(page, "connect")).toBeVisible();
      // Memory-only: the key is gone and asked for again.
      await expect(page.locator("#practice-secret")).toHaveValue("");
      await assertKeyNotStored(page, context, key);
      await page
        .getByRole("button", { name: m.practice.setupFlow.back, exact: true })
        .click();
      await expect(page.getByLabel(m.practice.role)).toHaveValue(
        "Staff engineer",
      );
      await page
        .getByRole("button", { name: m.practice.setupFlow.back, exact: true })
        .click();
      await expect(
        step(page, "question").getByRole("radio", {
          name: m.interview.modes.system_design,
          exact: true,
        }),
      ).toBeChecked();
      await page
        .getByRole("button", { name: m.practice.setupFlow.next.question })
        .click();
      await page
        .getByRole("button", { name: m.practice.setupFlow.next.settings })
        .click();
    }
    assertKeyOnlyToProvider(traffic, key);
    expect(errors).toEqual([]);
    await context.close();
  });

  test("an opted-in key survives a refresh in this tab and sign-out removes it", async ({
    browser,
  }, testInfo) => {
    test.setTimeout(180_000);
    const m = catalog();
    const context = await memberContext(browser, testInfo.project.name, "keep");
    const traffic = recordTraffic(context);
    await stubProvider(context, "Unused");
    await stubModels(context);
    const page = await context.newPage();
    const errors = watch(page);
    const key = syntheticKey();
    await page.goto("/en/member/interviews");
    await practiceMounted(page);
    await page
      .getByRole("button", { name: m.practice.setupFlow.next.question })
      .click();
    await page
      .getByRole("button", { name: m.practice.setupFlow.next.settings })
      .click();
    await expect(step(page, "connect")).toBeVisible();
    const keep = page.getByRole("checkbox", {
      name: m.practice.key.keep.label,
    });
    await expect(keep).not.toBeChecked();
    await page.locator("#practice-secret").fill(key);
    await assertKeyNotStored(page, context, key);
    await keep.check({ force: true });

    await page.reload();
    await practiceMounted(page);
    await expect(page.locator("#practice-secret")).toHaveValue(key);
    await expect(page.getByText(m.practice.key.keep.restored)).toBeVisible();
    // Only this tab's sessionStorage holds it: never localStorage or cookies.
    const kept = await page.evaluate(() => ({
      local: Object.entries(localStorage),
      tab: sessionStorage.getItem("prepkit.byok.tab"),
      cookie: document.cookie,
    }));
    expect(kept.tab).toContain(key);
    expect(JSON.stringify(kept.local) + kept.cookie).not.toContain(key);
    // A new tab in the same browser does not get it.
    const other = await context.newPage();
    await other.goto("/en/member/interviews");
    await practiceMounted(other);
    expect(
      await other.evaluate(() => sessionStorage.getItem("prepkit.byok.tab")),
    ).toBeNull();
    await other.close();

    await page.goto("/en/sign-out");
    await page.getByRole("button", { name: m.account.signOut.confirm }).click();
    await expect(
      page.getByRole("heading", { name: m.account.signOut.doneTitle }),
    ).toBeVisible();
    await assertKeyNotStored(page, context, key);
    assertKeyOnlyToProvider(traffic, key);
    expect(errors).toEqual([]);
    await context.close();
  });

  test("Connect with OpenRouter returns a key to this tab without pasting", async ({
    browser,
  }, testInfo) => {
    test.setTimeout(180_000);
    const m = catalog();
    const context = await memberContext(browser, testInfo.project.name, "pkce");
    const traffic = recordTraffic(context);
    await stubProvider(context, "Unused");
    await stubModels(context);
    const key = syntheticKey();
    const exchanges: Record<string, unknown>[] = [];
    // OpenRouter's consent page, stubbed: approve and redirect back.
    await context.route(/^https:\/\/openrouter\.ai\/auth\?/, (route) => {
      const url = new URL(route.request().url());
      expect(url.searchParams.get("code_challenge_method")).toBe("S256");
      expect(url.searchParams.get("code_challenge")).toMatch(
        /^[A-Za-z0-9_-]{43}$/,
      );
      const back = new URL(url.searchParams.get("callback_url") ?? "");
      expect(back.pathname).toBe("/en/member/interviews");
      expect(back.search).toBe("");
      back.searchParams.set("code", "synthetic-one-time-code");
      back.searchParams.set("state", url.searchParams.get("state") ?? "");
      // A page that redirects itself: WebKit cannot fulfill a 302 stub.
      return route.fulfill({
        status: 200,
        contentType: "text/html",
        body: `<!doctype html><script>location.replace(${JSON.stringify(back.toString())})</script>`,
      });
    });
    await context.route("https://openrouter.ai/api/v1/auth/keys", (route) => {
      exchanges.push(route.request().postDataJSON());
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ key }),
      });
    });
    const page = await context.newPage();
    const errors = watch(page);
    await page.goto("/en/member/interviews");
    await practiceMounted(page);
    await page
      .getByRole("button", { name: m.practice.setupFlow.next.question })
      .click();
    await page
      .getByRole("button", { name: m.practice.setupFlow.next.settings })
      .click();
    await page
      .getByRole("button", { name: m.practice.key.oauth.connect })
      .click();
    await practiceMounted(page);
    await expect(page.getByText(m.practice.key.oauth.connected)).toBeVisible();
    await expect(page.locator("#practice-secret")).toHaveValue(key);
    // The one-time code left the address bar; the verifier was used once.
    expect(new URL(page.url()).search).toBe("");
    expect(exchanges).toHaveLength(1);
    expect(exchanges[0]).toMatchObject({
      code: "synthetic-one-time-code",
      code_challenge_method: "S256",
    });
    expect(
      await page.evaluate(() => sessionStorage.getItem("prepkit.byok.pkce")),
    ).toBeNull();
    // Not opted in: memory only, nothing kept.
    await assertKeyNotStored(page, context, key);
    await expect(step(page, "connect")).toBeVisible();
    // The key reached OpenRouter's chat endpoint only; the server saw a code.
    for (const item of traffic)
      if (new URL(item.url).host !== "openrouter.ai")
        expect(`${item.url}${item.body}${item.headers}`).not.toContain(key);
    expect(errors).toEqual([]);
    await context.close();
  });

  test("Arabic RTL: the picker and the policy panel stay mirrored and accessible", async ({
    browser,
  }, testInfo) => {
    test.setTimeout(180_000);
    const ar = JSON.parse(readFileSync("messages/ar.json", "utf8"))
      .prepkit as Catalog;
    const context = await memberContext(browser, testInfo.project.name, "ar");
    await stubModels(context);
    const page = await context.newPage();
    const errors = watch(page);
    await page.goto("/ar/member/interviews");
    await practiceMounted(page);
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await openCatalog(page, ar);
    const picker = page.locator("[data-practice-question-picker]");
    await expect(picker.getByRole("radio").first()).toBeVisible({
      timeout: 30_000,
    });
    // The search icon sits at the inline start: the right edge in RTL.
    const search = picker.getByRole("searchbox", {
      name: ar.practice.setupFlow.picker.search,
    });
    const field = await search.boundingBox();
    const icon = await search
      .locator("xpath=preceding-sibling::*[1]")
      .boundingBox();
    expect(icon && field ? icon.x > field.x + field.width / 2 : false).toBe(
      true,
    );
    await axe(page, "ar question step");
    await picker.getByRole("radio").first().check();
    await page
      .getByRole("button", { name: ar.practice.setupFlow.next.question })
      .click();
    await page.getByRole("combobox", { name: ar.practice.company }).click();
    await page.getByRole("option").first().click();
    await expect(page.locator('[data-practice-policy="inline"]')).toBeVisible();
    await axe(page, "ar settings with policy");
    expect(errors).toEqual([]);
    await context.close();
  });
});
