import { randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";

import AxeBuilder from "@axe-core/playwright";
import {
  type Browser,
  type BrowserContext,
  type Page,
  type Request,
  type Route,
  devices,
} from "@playwright/test";
import postgres from "postgres";
import { expect, test } from "./support/test";

import {
  isCancelledFetchPageError,
  isCancelledPrefetchConsole,
  isCancelledRequest,
  isUnloadNoise,
  trackUnload,
} from "./support/diagnostics";
import {
  expectMarkReady,
  markButton,
  openStep,
  stepHeader,
  stepRow,
} from "./support/roadmap-timeline";

/**
 * Prompt 61, item P5.2: WCAG 2.1 AA on the journeys prompt 61 changed, on
 * the fixture-corpus runtime (fixture roadmap `p32-directory-roadmap` at
 * `/en/roadmaps/p32-directory-role`, 30 nodes).
 *
 * 1. Search: one h1, one main, the localized result range, a facet checkbox
 *    toggled by keyboard announces through the polite live region without
 *    losing focus, and an active-filter chip is removable by keyboard.
 * 2. Save and upvote on a listing detail: aria-pressed, a stable name and a
 *    polite announcement, focus kept on the control.
 * 3. Focus order and visibility over the first fifteen stops.
 * 4. Practice key validation is associated with the field; the disabled
 *    primary action describes its reason.
 * 5. Model combobox keyboard contract.
 * 6. Contrast (axe `color-contrast`) in light and dark, and states that do
 *    not rely on color alone.
 * 7. Arabic RTL and bidi isolation of commit hash and repository.
 * 8. Reflow at 200% zoom (640 CSS px at device scale factor 2).
 * 9. Reduced motion on the landing hero sample report.
 *
 * Synthetic data only: `@example.test` accounts, listings named with a
 * per-run token (retired in `finally`), a fixed synthetic `sk-or-v1-`-shaped
 * string, the model list stubbed and every browser call to openrouter.ai
 * answered locally.
 */

type Catalog = Record<string, any>;
type Locale = "en" | "ar";

const seedSecret = process.env.E2E_SEED_SECRET;
const databaseUrl = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];
const ROADMAP_ROLE_PATH = "/en/roadmaps/p32-directory-role";
const ROADMAP_SLUG = "p32-directory-roadmap";
// Synthetic, fixed and not a credential: only the shape of an OpenRouter key.
const KEY = `sk-or-v1-${"a1b2c3d4e5f60718".repeat(4)}`;
const MODEL_DEFAULT = "openai/gpt-6-luna";
const MODEL_SOL = "openai/gpt-6.1-sol";
const LABEL_DEFAULT = "OpenAI: GPT-6 Luna";
const LABEL_SOL = "OpenAI: GPT-6.1 Sol";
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
    {
      id: MODEL_SOL,
      label: LABEL_SOL,
      inputPricePer1k: "0.002",
      outputPricePer1k: "0.01",
      contextLength: 1000000,
      outputLimit: "max_tokens",
      recommended: false,
    },
  ],
  stale: false,
  fetchedAt: "2026-10-03T00:00:00.000Z",
};

function catalog(locale: Locale = "en"): Catalog {
  return JSON.parse(readFileSync(`messages/${locale}.json`, "utf8")).prepkit;
}

function projectDevice(name: string) {
  if (name === "mobile") return devices["iPhone 15"];
  return name === "webkit"
    ? devices["Desktop Safari"]
    : devices["Desktop Chrome"];
}

/** One documentation-range address per case: no shared rate-limit budget. */
function clientHeaders(seedText: string) {
  let hash = 0;
  for (const char of seedText) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  const address = `203.0.113.${10 + (hash % 240)}`;
  return { "x-real-ip": address, "x-forwarded-for": address };
}

function escapeRegExp(text: string) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function sql() {
  expect(databaseUrl, "TEST_DATABASE_URL or DATABASE_URL").toBeTruthy();
  return postgres(databaseUrl as string, { max: 1, prepare: false });
}

// ── ICU formatting for the assertions ───────────────────────────────────────

/** Index of the brace closing the one opened at `start`. */
function closingBrace(text: string, start: number) {
  let depth = 0;
  for (let i = start; i < text.length; i += 1) {
    if (text[i] === "{") depth += 1;
    else if (text[i] === "}") {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  throw new Error(`unbalanced ICU message: ${text}`);
}

function pluralBranches(source: string) {
  const branches = new Map<string, string>();
  let i = 0;
  while (i < source.length) {
    while (i < source.length && /\s/.test(source[i] ?? "")) i += 1;
    const open = source.indexOf("{", i);
    if (open < 0) break;
    const selector = source.slice(i, open).trim();
    const close = closingBrace(source, open);
    branches.set(selector, source.slice(open + 1, close));
    i = close + 1;
  }
  return branches;
}

/**
 * The subset of ICU MessageFormat the asserted catalog strings use: simple
 * `{name}` arguments and one `plural` argument with `=n`, CLDR categories
 * and `#`. Kept local so the spec does not load a second i18n runtime.
 */
function icu(
  message: string,
  values: Record<string, string | number>,
  locale: Locale,
): string {
  let out = "";
  let i = 0;
  while (i < message.length) {
    const char = message[i] ?? "";
    if (char !== "{") {
      out += char;
      i += 1;
      continue;
    }
    const close = closingBrace(message, i);
    const body = message.slice(i + 1, close);
    i = close + 1;
    const parts = body.split(",");
    const name = (parts[0] ?? "").trim();
    if (parts.length === 1) {
      out += String(values[name] ?? "");
      continue;
    }
    expect((parts[1] ?? "").trim(), `ICU kind in ${message}`).toBe("plural");
    const n = Number(values[name]);
    const second = body.indexOf(",", body.indexOf(",") + 1);
    const branches = pluralBranches(body.slice(second + 1));
    const chosen =
      branches.get(`=${n}`) ??
      branches.get(new Intl.PluralRules(locale).select(n)) ??
      branches.get("other") ??
      "";
    out += icu(
      chosen.replace(/#/g, new Intl.NumberFormat(locale).format(n)),
      values,
      locale,
    );
  }
  return out;
}

/** Comparable text: Latin digits, no bidi marks, collapsed whitespace. */
function norm(text: string | null | undefined) {
  return (text ?? "")
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[‎‏؜⁦-⁩]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

// ── diagnostics ─────────────────────────────────────────────────────────────

type Watch = {
  errors: string[];
  /** A negative response this case causes on purpose. */
  expectNegative: (pattern: RegExp, status: number) => void;
};

function watch(page: Page): Watch {
  const errors: string[] = [];
  const negatives: { pattern: RegExp; status: number; seen: number }[] = [];
  trackUnload(page);
  page.on("console", (message) => {
    if (message.type() !== "error") return;
    const text = message.text();
    if (isCancelledPrefetchConsole(text)) return;
    if (isUnloadNoise(page, text)) return;
    const status = Number(text.match(/status of (\d{3})/)?.[1]);
    if (
      status &&
      negatives.some((item) => item.status === status && item.seen > 0)
    )
      return;
    errors.push(`console: ${text}`);
  });
  page.on("pageerror", (error) => {
    if (isCancelledFetchPageError(error.message)) return;
    if (isUnloadNoise(page, error.message)) return;
    errors.push(`page: ${error.message}`);
  });
  page.on("requestfailed", (request: Request) => {
    const failure = request.failure()?.errorText ?? "failed";
    if (isCancelledRequest(failure)) return;
    errors.push(`request: ${request.method()} ${request.url()} ${failure}`);
  });
  page.on("response", (response) => {
    const status = response.status();
    if (status < 400) return;
    const match = negatives.find(
      (item) => item.pattern.test(response.url()) && item.status === status,
    );
    if (match) {
      match.seen += 1;
      return;
    }
    errors.push(`response: ${status} ${response.url()}`);
  });
  return {
    errors,
    expectNegative: (pattern, status) =>
      negatives.push({ pattern, status, seen: 0 }),
  };
}

type AxeOutcome = { id: string; impact: string | null; nodes: string[] };

/**
 * WCAG 2.1 A/AA axe run with `color-contrast` explicitly enabled. Serious
 * and critical violations fail, and so does any contrast violation.
 */
/**
 * Let finite CSS transitions and animations finish (and any route progress
 * end) before axe samples colors: on a loaded host WebKit can otherwise
 * measure a control mid-fade and report a contrast it never rests at.
 */
async function settleForAxe(page: Page) {
  await page
    .locator('[data-pk-route-progress="loading"]')
    .waitFor({ state: "detached", timeout: 10_000 })
    .catch(() => undefined);
  await page.evaluate(() =>
    Promise.race([
      Promise.all(
        document
          .getAnimations()
          .filter(
            (animation) =>
              animation.effect?.getComputedTiming().endTime !==
              Number.POSITIVE_INFINITY,
          )
          .map((animation) => animation.finished.catch(() => undefined)),
      ),
      new Promise((resolve) => setTimeout(resolve, 3_000)),
    ]),
  );
}

async function axe(page: Page, label: string) {
  await settleForAxe(page);
  const result = await new AxeBuilder({ page })
    .withTags(AXE_TAGS)
    .options({ rules: { "color-contrast": { enabled: true } } })
    .analyze();
  const blocking: AxeOutcome[] = result.violations
    .filter(
      (item) =>
        item.impact === "serious" ||
        item.impact === "critical" ||
        item.id === "color-contrast",
    )
    .map((item) => ({
      id: item.id,
      impact: item.impact ?? null,
      nodes: item.nodes.slice(0, 5).map((node) => node.target.join(" ")),
    }));
  const contrastIncomplete =
    result.incomplete.find((item) => item.id === "color-contrast")?.nodes
      .length ?? 0;
  test.info().annotations.push({
    type: "axe",
    description: `${label}: ${result.violations.length} violations (${blocking.length} blocking), ${result.passes.length} passes, ${contrastIncomplete} contrast nodes need review`,
  });
  expect(blocking, `axe ${label}`).toEqual([]);
}

// ── provider and catalog stubs ──────────────────────────────────────────────

/** Nothing reaches openrouter.ai; every call is counted and refused. */
async function blockProvider(context: BrowserContext) {
  const calls: string[] = [];
  await context.route(/^https:\/\/openrouter\.ai\//, async (route) => {
    calls.push(route.request().url());
    await route.fulfill({ status: 404, body: "not used by this suite" });
  });
  return calls;
}

/** Serve `interview.models` from MOCK_MODELS inside any tRPC batch. */
async function stubModels(context: BrowserContext) {
  await context.route(/\/api\/trpc\/[^?]*interview\.models/, async (route) => {
    // A navigation can cancel the batch while it is in flight.
    await serveModels(route).catch(() => undefined);
  });
}

async function serveModels(route: Route) {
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

// ── accounts and fixtures ───────────────────────────────────────────────────

type ContextOptions = {
  locale?: Locale;
  colorScheme?: "light" | "dark";
  /** CSS viewport override; the device scale factor goes with it. */
  viewport?: { width: number; height: number };
  deviceScaleFactor?: number;
};

async function newContext(
  browser: Browser,
  project: string,
  label: string,
  options: ContextOptions = {},
) {
  const device = projectDevice(project);
  const context = await browser.newContext({
    ...device,
    ...(options.viewport ? { viewport: options.viewport } : {}),
    ...(options.deviceScaleFactor
      ? { deviceScaleFactor: options.deviceScaleFactor }
      : {}),
    locale: options.locale === "ar" ? "ar-SA" : "en-US",
    colorScheme: options.colorScheme ?? "light",
    reducedMotion: "reduce",
    extraHTTPHeaders: clientHeaders(`p61-a11y-${project}-${label}`),
  });
  // Bounded waits, so a stalled navigation fails at its own line.
  context.setDefaultNavigationTimeout(60_000);
  context.setDefaultTimeout(30_000);
  return context;
}

async function seed(context: BrowserContext, label: string): Promise<string> {
  expect(seedSecret, "E2E_SEED_SECRET is required").toBeTruthy();
  const response = await context.request.post("/api/test/seed-session", {
    headers: { "x-e2e-seed-secret": seedSecret as string },
    data: {
      email: `p61-a11y-${label}-${randomUUID().slice(0, 8)}@example.test`,
    },
  });
  expect(response.ok()).toBe(true);
  return ((await response.json()) as { user: { id: string } }).user.id;
}

function newToken() {
  return `p61a11y${randomUUID().replace(/-/g, "").slice(0, 8)}`;
}

/**
 * Four approved listings named with `token`: two books, two resources. Each
 * carries a synthetic 40-hex source commit so the attribution footer shows
 * the seven-character version with the full value beside it.
 */
async function seedListings(db: postgres.Sql, token: string) {
  const attribution = {
    sourceUrl: "https://example.invalid/p61-a11y-source",
    party: "P61 Synthetic Publisher",
    notice: "Synthetic test notice.",
    licenseSnapshotHash: null,
    acquisitionMethod: "manual",
    contentHash: null,
    modificationNote: "Created for the prompt 61 P5.2 accessibility gate.",
    section: "directory",
  };
  const commit = randomBytes(20).toString("hex");
  for (let n = 0; n < 4; n += 1) {
    const book = n < 2;
    const slug = `${token}-${n}`;
    await db`insert into prepkit_listings
      (slug, title, description, url, type, difficulty, price_model, status,
       source_repo, source_commit, last_synced, license, content_mode,
       attribution)
      values (${slug}, ${`${token} practice set ${n}`},
        ${"Synthetic description for an accessibility gate."},
        ${`https://example.invalid/${slug}`}, ${book ? "book" : "resource"},
        'easy', 'free', 'pending',
        'tech-interview-handbook', ${commit}, ${new Date().toISOString()},
        'mit', 'original', ${db.json(attribution)})`;
    await db`insert into prepkit_listing_tags (listing_id, topic_id)
      select id, ${book ? "graphs" : "arrays"} from prepkit_listings where slug = ${slug}`;
    await db`insert into prepkit_listing_categories (listing_id, category_id)
      select id, 'algorithms' from prepkit_listings where slug = ${slug}`;
  }
  await db`update prepkit_listings set status = 'approved' where slug like ${`${token}-%`}`;
  return { commit, slug: `${token}-0`, title: `${token} practice set 0` };
}

async function retireListings(db: postgres.Sql, token: string) {
  const like = `${token}-%`;
  await db`delete from prepkit_favorites where target_type = 'listing' and target_id in (select id from prepkit_listings where slug like ${like})`;
  await db`delete from prepkit_listing_upvotes where listing_id in (select id from prepkit_listings where slug like ${like})`;
  await db`delete from prepkit_listing_tags where listing_id in (select id from prepkit_listings where slug like ${like})`;
  await db`delete from prepkit_listing_categories where listing_id in (select id from prepkit_listings where slug like ${like})`;
  await db`update prepkit_listings set status = 'retired' where slug like ${like}`;
}

async function roadmapNodes(db: postgres.Sql) {
  const rows = await db<{ id: string; roadmap_id: string }[]>`
    select n.id, n.roadmap_id from prepkit_roadmap_nodes n
      join prepkit_roadmaps r on r.id = n.roadmap_id
     where r.slug = ${ROADMAP_SLUG} and r.status = 'approved'
       -- Steps only (prompt 64 step model): the root is the introduction,
       -- so the fixture's 30 nodes are 29 steps.
       and n.parent_id is not null
       and not exists (select 1 from prepkit_roadmap_nodes c where c.parent_id = n.id)
     order by n.position`;
  expect(rows.length, "fixture roadmap steps").toBe(29);
  return {
    roadmapId: rows[0]?.roadmap_id as string,
    ids: rows.map((row) => row.id),
  };
}

// ── page helpers ────────────────────────────────────────────────────────────

async function settled(page: Page) {
  await page.waitForLoadState("networkidle");
}

async function practiceMounted(page: Page) {
  await page.locator("[data-practice]").first().waitFor({ timeout: 60_000 });
}

function step(page: Page, name: "question" | "settings" | "connect") {
  return page.locator(`[data-practice-step="${name}"]`);
}

async function toConnect(page: Page, m: Catalog) {
  await page
    .getByRole("button", { name: m.practice.setupFlow.next.question })
    .click();
  await expect(step(page, "settings")).toBeVisible();
  // Each step heading receives focus when the member moves to it.
  await expect(step(page, "settings").locator("h3").first()).toBeFocused();
  const next = page.getByRole("button", {
    name: m.practice.setupFlow.next.settings,
  });
  await expect(next).toBeEnabled({ timeout: 30_000 });
  await next.click();
  await expect(step(page, "connect")).toBeVisible();
  await expect(page.locator("#practice-secret")).toBeVisible();
}

function combobox(page: Page) {
  return page.locator("[data-practice-model-combobox] [role=combobox]");
}

/** The texts of every live region on the page, normalized. */
async function liveTexts(page: Page) {
  const texts = await page
    .locator('[role="status"], [role="alert"], [aria-live]')
    .allTextContents();
  return texts.map(norm).filter(Boolean);
}

/**
 * Put the sequential focus navigation starting point at the top of the
 * document. `blur()` alone leaves Chromium's starting point on the blurred
 * element (see `prepkit-a11y-hardening.spec.ts`).
 */
async function focusFromTop(page: Page) {
  // The probe below adds a node to <body>. Before hydration finishes that
  // node is a mismatch (React #418) and React re-renders the tree, which
  // drops focus; on a loaded host WebKit can still be hydrating at network
  // idle. Every ClientButton reports when it has hydrated.
  await page.waitForFunction(
    () => !document.querySelector('[data-pk-hydration-gate="pending"]'),
  );
  await page.evaluate(() => {
    (document.activeElement as HTMLElement | null)?.blur();
    window.scrollTo(0, 0);
    const start = document.createElement("span");
    start.tabIndex = -1;
    start.id = "p61-a11y-focus-start";
    document.body.prepend(start);
    start.focus();
  });
  await page.keyboard.press("Tab");
  await page.evaluate(() =>
    document.getElementById("p61-a11y-focus-start")?.remove(),
  );
}

type FocusStop = {
  desc: string;
  visible: boolean;
  width: number;
  height: number;
  left: number;
  right: number;
  viewportWidth: number;
  outlineStyle: string;
  outlineWidth: number;
  boxShadow: string;
  inMain: boolean;
};

/** What has focus now, with its box and its computed focus indicator. */
async function focusStop(page: Page): Promise<FocusStop | null> {
  return page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    if (!el || el === document.body || el === document.documentElement)
      return null;
    // A visually hidden native radio or checkbox shows its focus on the
    // wrapping label (`has-[:focus-visible]:outline`); measure that box.
    const own = el.getBoundingClientRect();
    const proxy =
      el instanceof HTMLInputElement &&
      (el.type === "radio" || el.type === "checkbox") &&
      (own.width < 2 || own.height < 2)
        ? ((el.labels?.[0] as HTMLElement | undefined) ?? el)
        : el;
    const rect = proxy.getBoundingClientRect();
    const style = getComputedStyle(proxy);
    const visible =
      typeof proxy.checkVisibility === "function"
        ? proxy.checkVisibility({
            checkOpacity: true,
            checkVisibilityCSS: true,
          })
        : style.visibility !== "hidden" && style.display !== "none";
    const name =
      el.getAttribute("aria-label") ??
      (el.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 40);
    const desc = `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ""}${
      el.getAttribute("href") ? `[href=${el.getAttribute("href")}]` : ""
    } "${name}"`;
    return {
      desc,
      visible,
      width: rect.width,
      height: rect.height,
      left: rect.left,
      right: rect.right,
      viewportWidth: document.documentElement.clientWidth,
      outlineStyle: style.outlineStyle,
      outlineWidth: Number.parseFloat(style.outlineWidth) || 0,
      boxShadow: style.boxShadow,
      inMain: Boolean(el.closest("main")),
    };
  });
}

function hasIndicator(stop: FocusStop) {
  return (
    (stop.outlineStyle !== "none" && stop.outlineWidth > 0) ||
    (stop.boxShadow !== "none" && stop.boxShadow !== "")
  );
}

async function noHorizontalOverflow(page: Page) {
  return page.evaluate(
    () =>
      document.documentElement.scrollWidth <=
      document.documentElement.clientWidth + 1,
  );
}

const TITLE = "@prepkit-61-a11y @a11y";

// ── 1. search: landmarks, result range, facet live region, chip removal ─────

for (const locale of ["en", "ar"] as const) {
  test(`${TITLE} ${locale} search: one h1 and main, localized range, keyboard facet announces politely and keeps focus, chip removable by keyboard`, async ({
    browser,
  }, testInfo) => {
    test.setTimeout(180_000);
    const m = catalog(locale);
    const db = sql();
    const token = newToken();
    const mobile = testInfo.project.name === "mobile";
    const context = await newContext(
      browser,
      testInfo.project.name,
      `${locale}-search`,
      { locale },
    );
    try {
      await seedListings(db, token);
      const page = await context.newPage();
      const w = watch(page);
      // Facet status changes are recorded with the focused element's id at
      // that moment; the record survives the form's document navigation.
      const facetLog: { text: string; active: string }[] = [];
      await page.exposeFunction(
        "__p61A11yFacet",
        (text: string, active: string) => {
          facetLog.push({ text: norm(text), active });
        },
      );
      await page.goto(`/${locale}/search?q=${token}`);
      await settled(page);
      await expect(page.locator("html")).toHaveAttribute(
        "dir",
        locale === "ar" ? "rtl" : "ltr",
      );
      await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(
        icu(m.search.headingQuery, { query: token }, locale),
      );
      await expect(page.getByRole("main")).toHaveCount(1);

      const range = page.locator("[data-pk-result-range]");
      const all = icu(
        m.search.showingRange,
        { start: "1", end: "4", total: 4 },
        locale,
      );
      await expect
        .poll(async () => norm(await range.textContent()))
        .toBe(norm(all));
      await axe(page, `${locale} search results`);

      // Keyboard: focus the Book box, Space toggles it.
      if (mobile)
        await page
          .locator("main button")
          .filter({ has: page.locator("svg.lucide-sliders-horizontal") })
          .click();
      const scope = mobile ? page.getByRole("dialog") : page.locator("aside");
      const boxId = mobile ? "pk-sheet-type-book" : "pk-rail-type-book";
      const book = scope.locator(`[id="${boxId}"]`);
      await expect(book).toHaveAccessibleName(
        new RegExp(`^${escapeRegExp(m.registries.listingTypes.book)}`),
      );
      await expect(book).not.toBeChecked();
      await page.evaluate(() => {
        const record = (
          window as unknown as {
            __p61A11yFacet: (text: string, active: string) => void;
          }
        ).__p61A11yFacet;
        for (const status of document.querySelectorAll("[role=status]")) {
          new MutationObserver(() =>
            record(status.textContent ?? "", document.activeElement?.id ?? ""),
          ).observe(status, {
            childList: true,
            subtree: true,
            characterData: true,
          });
        }
      });
      // The facet form's own status line, next to the boxes.
      await expect(scope.getByRole("status").first()).toBeAttached();
      await book.focus();
      await expect(book).toBeFocused();
      await page.keyboard.press("Space");
      await page.waitForURL(/type=book/);
      await settled(page);
      // "Updating results" was announced while focus stayed on the box.
      expect(facetLog, "facet status announcements").toContainEqual({
        text: norm(m.search.facetsUpdating),
        active: boxId,
      });

      // The new range is announced in the polite live region, focus is back
      // on the box (the phone drawer closes on navigation, so the restored
      // focus is checked on the desktop rail).
      const filtered = icu(
        m.search.showingRange,
        { start: "1", end: "2", total: 2 },
        locale,
      );
      await expect.poll(() => liveTexts(page)).toContain(norm(filtered));
      const announcer = page
        .locator('main p[role="status"][aria-live="polite"]')
        .filter({ hasText: /\S/ })
        .first();
      await expect(announcer).toHaveAttribute("aria-live", "polite");
      if (!mobile) {
        const restored = page.locator("aside").locator(`[id="${boxId}"]`);
        await expect(restored).toBeChecked();
        await expect(restored).toBeFocused();
      }
      await expect
        .poll(async () => norm(await range.textContent()))
        .toBe(norm(filtered));

      // Active-filter chip: a named link removed with Enter.
      const chipName = icu(
        m.ui.filters.remove,
        { label: m.registries.listingTypes.book },
        locale,
      );
      const chip = page
        .getByRole("list", { name: m.ui.filters.active })
        .getByRole("link", { name: chipName, exact: true });
      await expect(chip).toHaveCount(1);
      await expect(chip).toHaveAccessibleName(chipName);
      await chip.focus();
      await expect(chip).toBeFocused();
      await page.keyboard.press("Enter");
      await page.waitForURL((url) => !url.search.includes("type=book"));
      await settled(page);
      await expect
        .poll(async () => norm(await range.textContent()))
        .toBe(norm(all));
      await expect(
        page.getByRole("list", { name: m.ui.filters.active }),
      ).toHaveCount(0);
      expect(w.errors).toEqual([]);
    } finally {
      await retireListings(db, token);
      await db.end({ timeout: 5 });
      await context.close();
    }
  });
}

// ── 2. Save and upvote announcements on a listing detail ────────────────────

test(`${TITLE} en listing detail: Free member saves and upvotes by keyboard; state, name, announcement and focus`, async ({
  browser,
}, testInfo) => {
  test.setTimeout(180_000);
  const m = catalog("en");
  const fav = m.detail.actions.favorite;
  const up = m.detail.actions.upvote;
  const db = sql();
  const token = newToken();
  const context = await newContext(browser, testInfo.project.name, "save");
  try {
    const { slug, title } = await seedListings(db, token);
    await seed(context, "save");
    const page = await context.newPage();
    const w = watch(page);
    await page.goto(`/en/listings/${slug}`);
    await settled(page);
    const actions = page.getByRole("group", { name: m.detail.actions.label });

    // Save: one toggle, found by either state's name.
    const save = actions.getByRole("button", {
      name: new RegExp(
        `^(${escapeRegExp(fav.save)}|${escapeRegExp(fav.saved)}) ${escapeRegExp(title)}$`,
      ),
    });
    await expect(save).toHaveCount(1);
    await expect(save).toBeEnabled({ timeout: 30_000 });
    await expect(save).toHaveAttribute("aria-pressed", "false");
    await expect(save).toHaveAccessibleName(`${fav.save} ${title}`);
    const saveBox = save.locator("xpath=..");
    const checking = saveBox.locator("[data-favorite-status]");
    await expect(checking).toHaveAttribute("aria-live", "polite");
    await expect(checking).toHaveText("");
    await save.focus();
    let persisted = page.waitForResponse(
      (r) => r.url().includes("roadmaps.toggleFavorite") && r.ok(),
    );
    await page.keyboard.press("Enter");
    await persisted;
    await expect(save).toHaveAttribute("aria-pressed", "true");
    await expect(save).toHaveAccessibleName(`${fav.saved} ${title}`);
    await expect(saveBox.getByRole("status")).toHaveText(fav.account);
    await expect(save).toBeFocused();
    // Unsave with Space: the pressed state carries the change.
    persisted = page.waitForResponse(
      (r) => r.url().includes("roadmaps.toggleFavorite") && r.ok(),
    );
    await page.keyboard.press("Space");
    await persisted;
    await expect(save).toHaveAttribute("aria-pressed", "false");
    await expect(save).toHaveAccessibleName(`${fav.save} ${title}`);
    await expect(save).toBeFocused();

    // Upvote.
    const upvote = actions.getByRole("button", {
      name: new RegExp(
        `^(${escapeRegExp(up.label)}|${escapeRegExp(up.upvoted)}) ${escapeRegExp(title)}$`,
      ),
    });
    await expect(upvote).toBeEnabled({ timeout: 30_000 });
    await expect(upvote).toHaveAttribute("aria-pressed", "false");
    const upStatus = page.locator("[data-upvote-status]");
    await expect(upStatus).toHaveAttribute("aria-live", "polite");
    await upvote.focus();
    let voted = page.waitForResponse(
      (r) => r.url().includes("listings.setUpvote") && r.ok(),
    );
    await page.keyboard.press("Space");
    await voted;
    await expect(upvote).toHaveAttribute("aria-pressed", "true");
    await expect(upvote).toHaveAccessibleName(`${up.upvoted} ${title}`);
    await expect(upStatus).toHaveText(up.saved);
    await expect(page.locator("[data-upvote-count]")).toHaveText(
      icu(up.count, { count: 1 }, "en"),
    );
    await expect(upvote).toBeFocused();
    voted = page.waitForResponse(
      (r) => r.url().includes("listings.setUpvote") && r.ok(),
    );
    await page.keyboard.press("Enter");
    await voted;
    await expect(upvote).toHaveAttribute("aria-pressed", "false");
    await expect(upStatus).toHaveText(up.removed);
    await expect(upvote).toBeFocused();
    await axe(page, "en listing detail after save and upvote");
    expect(w.errors).toEqual([]);
  } finally {
    await retireListings(db, token);
    await db.end({ timeout: 5 });
    await context.close();
  }
});

// ── 3. focus order and visibility ───────────────────────────────────────────

const FOCUS_ROUTES = [
  { path: "/en/search", member: false },
  { path: "/en/roadmaps", member: false },
  { path: "/en/questions", member: false },
  { path: "/en/member/interviews", member: true },
] as const;

for (const route of FOCUS_ROUTES) {
  test(`${TITLE} ${route.path} first fifteen Tab stops: skip link first, every stop visible with a focus indicator`, async ({
    browser,
  }, testInfo) => {
    test.setTimeout(180_000);
    const m = catalog("en");
    const context = await newContext(
      browser,
      testInfo.project.name,
      `focus${route.path}`,
    );
    const provider = await blockProvider(context);
    await stubModels(context);
    try {
      if (route.member) await seed(context, "focus");
      const page = await context.newPage();
      const w = watch(page);
      await page.goto(route.path);
      if (route.member) await practiceMounted(page);
      await settled(page);

      await focusFromTop(page);
      const skip = page.locator('a[href="#main-content"]');
      await expect(skip).toBeFocused();
      await expect(skip).toHaveAccessibleName(m.shell.skipToContent);
      const stops: FocusStop[] = [];
      const first = await focusStop(page);
      expect(first, "skip link has focus").not.toBeNull();
      stops.push(first as FocusStop);
      for (let i = 1; i < 15; i += 1) {
        await page.keyboard.press("Tab");
        const stop = await focusStop(page);
        expect(stop, `Tab stop ${i + 1} left the document`).not.toBeNull();
        stops.push(stop as FocusStop);
      }
      const hidden = stops
        .filter((s) => !s.visible || s.width < 2 || s.height < 2)
        .map((s) => `${s.desc} ${s.width}x${s.height}`);
      expect(hidden, "focus on a hidden or zero-size element").toEqual([]);
      const unmarked = stops
        .filter((s) => !hasIndicator(s))
        .map((s) => `${s.desc} outline=${s.outlineStyle}/${s.outlineWidth}`);
      expect(unmarked, "focus without a visible indicator").toEqual([]);
      // Shift+Tab walks back without a trap.
      await page.keyboard.press("Shift+Tab");
      const back = await focusStop(page);
      expect(back?.desc).toBe(stops[13]?.desc);

      // The skip link moves focus to the main landmark.
      await focusFromTop(page);
      await expect(skip).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(page.locator("#main-content")).toBeFocused();
      expect(provider, "no provider call").toEqual([]);
      expect(w.errors).toEqual([]);
    } finally {
      await context.close();
    }
  });
}

// ── 4. practice key validation and the disabled reason ──────────────────────

test(`${TITLE} en practice setup: malformed key is invalid and described by its localized message; Next stays enabled and moves to the field`, async ({
  browser,
}, testInfo) => {
  test.setTimeout(180_000);
  const m = catalog("en");
  const shape = m.practice.key.shape;
  const context = await newContext(browser, testInfo.project.name, "key");
  const provider = await blockProvider(context);
  await stubModels(context);
  try {
    await seed(context, "key");
    const page = await context.newPage();
    const w = watch(page);
    await page.goto("/en/member/interviews");
    await practiceMounted(page);
    await toConnect(page, m);
    await expect(combobox(page)).toHaveValue(LABEL_DEFAULT, {
      timeout: 30_000,
    });

    const field = page.locator("#practice-secret");
    await expect(field).toHaveAccessibleName(m.practice.keyLabel);
    const review = page.getByRole("button", {
      name: m.practice.wizard.nextReview,
    });
    // Prompt 70 P2-4: Next stays enabled without a key. Pressing it keeps the
    // step, moves focus to the field and shows the field's own error.
    const connect = page.locator('[data-practice-step="connect"]');
    const nextKeepsStep = async () => {
      await expect(review).toBeEnabled({ timeout: 30_000 });
      await review.click();
      await expect(field).toBeFocused();
      await expect(field).toHaveAttribute("aria-invalid", "true");
      await expect(connect).toBeVisible();
    };
    await nextKeepsStep();
    await expect(field).toHaveAccessibleDescription(
      new RegExp(escapeRegExp(shape.empty)),
    );

    // Too short: invalid, and the message is the field's description.
    await field.fill("sk-or-v1-short");
    await expect(field).toHaveAttribute("aria-invalid", "true");
    await expect(field).toHaveAttribute(
      "aria-describedby",
      /(^|\s)practice-key-shape(\s|$)/,
    );
    await expect(page.locator("#practice-key-shape")).toHaveText(shape.short);
    await expect(field).toHaveAccessibleDescription(
      new RegExp(escapeRegExp(shape.short)),
    );
    await nextKeepsStep();
    await axe(page, "en connect step with an invalid key");

    // Spaces: a different localized message, still associated.
    await field.fill(`${KEY.slice(0, 20)} ${KEY.slice(20)}`);
    await expect(field).toHaveAttribute("aria-invalid", "true");
    await expect(field).toHaveAccessibleDescription(
      new RegExp(escapeRegExp(shape.spaces)),
    );

    // Another prefix shows as an error but does not block (prompt 70 P2-4).
    await field.fill(`sk-other-${"0".repeat(32)}`);
    await expect(field).toHaveAttribute("aria-invalid", "true");
    await expect(review).toBeEnabled();
    await expect(field).toHaveAccessibleDescription(
      new RegExp(escapeRegExp(shape.prefix)),
    );

    // A well-formed key clears the invalid state and enables the action.
    await field.fill(KEY);
    await expect(field).toHaveAttribute("aria-invalid", "false");
    await expect(field).toHaveAccessibleDescription(
      new RegExp(escapeRegExp(shape.ok)),
    );
    await expect(review).toBeEnabled({ timeout: 30_000 });
    await field.fill("");
    expect(provider, "no provider call").toEqual([]);
    expect(w.errors).toEqual([]);
  } finally {
    await context.close();
  }
});

// ── 5. model combobox keyboard ──────────────────────────────────────────────

test(`${TITLE} en model combobox: aria-expanded, aria-activedescendant into the listbox, Enter selects, Escape closes with focus kept`, async ({
  browser,
}, testInfo) => {
  test.setTimeout(180_000);
  const m = catalog("en");
  const context = await newContext(browser, testInfo.project.name, "combo");
  const provider = await blockProvider(context);
  await stubModels(context);
  try {
    await seed(context, "combo");
    const page = await context.newPage();
    const w = watch(page);
    await page.goto("/en/member/interviews");
    await practiceMounted(page);
    await toConnect(page, m);
    const input = combobox(page);
    await expect(input).toHaveValue(LABEL_DEFAULT, { timeout: 30_000 });
    await expect(input).toHaveAccessibleName(m.practice.model);
    // Prompt 62 P1-14: the chosen model's name stays in the field (its
    // value, checked above) and the help line describes how to search.
    await expect(input).toHaveAccessibleDescription(m.practice.models.help);
    await expect(input).toHaveAttribute("aria-expanded", "false");
    await expect(input).not.toHaveAttribute("aria-activedescendant", /.+/);

    await input.focus();
    await page.keyboard.press("ArrowDown");
    await expect(input).toHaveAttribute("aria-expanded", "true");
    const listId = (await input.getAttribute("aria-controls")) ?? "";
    expect(listId).toBeTruthy();
    const listbox = page.locator(`[id="${listId}"]`);
    await expect(listbox).toHaveAttribute("role", "listbox");
    await expect(listbox).toHaveAccessibleName(m.practice.models.listLabel);
    await expect(listbox.getByRole("option")).toHaveCount(2);
    // Opening activates an option; ArrowDown then moves to another one.
    const opened = (await input.getAttribute("aria-activedescendant")) ?? "";
    expect(opened).toBeTruthy();
    await expect(listbox.locator(`[id="${opened}"]`)).toHaveAttribute(
      "role",
      "option",
    );
    // Which option opening lands on (the selected one, or the next when the
    // list was already open) is not asserted; only that it is an option.
    // Home then ArrowDown walks from the first option to the second.
    const firstId =
      (await listbox.getByRole("option").first().getAttribute("id")) ?? "";
    await page.keyboard.press("Home");
    await expect(input).toHaveAttribute("aria-activedescendant", firstId);
    await page.keyboard.press("ArrowDown");
    await expect(input).not.toHaveAttribute("aria-activedescendant", firstId);
    const active = (await input.getAttribute("aria-activedescendant")) ?? "";
    const option = listbox.locator(`[id="${active}"]`);
    await expect(option).toHaveAttribute("role", "option");
    await expect(option).toContainText(MODEL_SOL);
    await expect(input).toBeFocused();

    await page.keyboard.press("Enter");
    await expect(input).toHaveAttribute("aria-expanded", "false");
    await expect(listbox).toBeHidden();
    await expect(input).toBeFocused();
    await expect(input).toHaveValue(LABEL_SOL);

    await page.keyboard.press("ArrowDown");
    await expect(input).toHaveAttribute("aria-expanded", "true");
    await expect(listbox).toBeVisible();
    await axe(page, "en model list open");
    await page.keyboard.press("Escape");
    await expect(input).toHaveAttribute("aria-expanded", "false");
    await expect(listbox).toBeHidden();
    await expect(input).toBeFocused();
    await expect(input).toHaveValue(LABEL_SOL);
    await expect(input).not.toHaveAttribute("aria-activedescendant", /.+/);
    expect(provider, "no provider call").toEqual([]);
    expect(w.errors).toEqual([]);
  } finally {
    await context.close();
  }
});

// ── 6. contrast in both themes and states not conveyed by color alone ───────

test(`${TITLE} en contrast in light and dark on search, listing, roadmap progress and plans; saved and completed states are not color-only`, async ({
  browser,
}, testInfo) => {
  test.setTimeout(180_000);
  const m = catalog("en");
  const fav = m.detail.actions.favorite;
  const db = sql();
  const token = newToken();
  const context = await newContext(browser, testInfo.project.name, "contrast");
  let userId = "";
  try {
    const { slug, title } = await seedListings(db, token);
    userId = await seed(context, "contrast");
    const { roadmapId, ids } = await roadmapNodes(db);
    const done = ids.slice(0, 3);
    await db`insert into prepkit_roadmap_progress
      (user_id, roadmap_id, completed_node_ids, version)
      values (${userId}, ${roadmapId}, ${done}::uuid[], 1)`;
    const page = await context.newPage();
    const w = watch(page);

    // Saved vs unsaved: pressed state, visible text and icon all change.
    await page.goto(`/en/listings/${slug}`);
    await settled(page);
    const save = page
      .getByRole("group", { name: m.detail.actions.label })
      .getByRole("button", {
        name: new RegExp(
          `^(${escapeRegExp(fav.save)}|${escapeRegExp(fav.saved)}) `,
        ),
      });
    await expect(save).toBeEnabled({ timeout: 30_000 });
    await expect(save).toHaveAttribute("aria-pressed", "false");
    const shown = save.locator("span:not(.sr-only)");
    await expect(shown).toHaveText(fav.save);
    await expect(save.locator("svg.lucide-bookmark")).toHaveCount(1);
    const persisted = page.waitForResponse(
      (r) => r.url().includes("roadmaps.toggleFavorite") && r.ok(),
    );
    await save.click();
    await persisted;
    await expect(save).toHaveAttribute("aria-pressed", "true");
    await expect(shown).toHaveText(fav.saved);
    await expect(save.locator("svg.lucide-bookmark-check")).toHaveCount(1);
    await expect(save).toHaveAccessibleName(`${fav.saved} ${title}`);

    // Completed vs incomplete steps (prompt 66): a text status beside the
    // number, never colour alone, and a mark button named after the step.
    await page.goto(ROADMAP_ROLE_PATH);
    await settled(page);
    const summary = m.detail.progress.summary.split(" (")[0] as string;
    await expect(
      page.getByRole("progressbar", {
        name: new RegExp(
          `^${escapeRegExp(icu(summary, { done: "3", total: "29" }, "en"))}`,
        ),
      }),
    ).toBeAttached();
    const timeline = m.detail.timeline;
    for (const id of ids.slice(0, 4)) {
      const isDone = done.includes(id);
      const pill = stepRow(page, id).locator("[data-step-status]");
      if (isDone) await expect(pill).toHaveText(timeline.status.done);
      else await expect(pill).not.toHaveText(timeline.status.done);
      await expect(pill.locator("svg")).toHaveCount(1);
      await openStep(page, id);
      await expectMarkReady(page, id);
      const named = isDone ? timeline.markNotDoneNamed : timeline.markDoneNamed;
      await expect(markButton(page, id)).toHaveAccessibleName(
        new RegExp(`^${escapeRegExp(named.split("{title}")[0] as string)}`),
      );
    }
    const snapshot = await stepHeader(page, done[0] as string).ariaSnapshot();
    expect(snapshot).toContain(timeline.status.done);

    const pages = [
      { label: "search", path: `/en/search?q=${token}` },
      { label: "listing detail", path: `/en/listings/${slug}` },
      { label: "roadmap with progress", path: ROADMAP_ROLE_PATH },
    ];
    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
      for (const item of pages) {
        await page.goto(item.path);
        await settled(page);
        await expect(page.locator("html")).toHaveClass(
          new RegExp(`\\b${colorScheme}\\b`),
        );
        await axe(page, `en ${colorScheme} ${item.label}`);
      }
    }
    expect(w.errors).toEqual([]);
  } finally {
    if (userId)
      await db`delete from prepkit_roadmap_progress where user_id = ${userId}`;
    await retireListings(db, token);
    await db.end({ timeout: 5 });
    await context.close();
  }
});

// ── 7. Arabic RTL and bidi isolation ────────────────────────────────────────

test(`${TITLE} ar search and listing detail: rtl, commit hash and repository isolated LTR, no horizontal overflow`, async ({
  browser,
}, testInfo) => {
  test.setTimeout(180_000);
  const m = catalog("ar");
  const db = sql();
  const token = newToken();
  const context = await newContext(browser, testInfo.project.name, "rtl", {
    locale: "ar",
  });
  try {
    const { commit, slug } = await seedListings(db, token);
    const page = await context.newPage();
    const w = watch(page);

    await page.goto(`/ar/search?q=${token}`);
    await settled(page);
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(page.locator("html")).toHaveAttribute("lang", /^ar/);
    await expect
      .poll(async () =>
        norm(await page.locator("[data-pk-result-range]").textContent()),
      )
      .toBe(
        norm(
          icu(m.search.showingRange, { start: "1", end: "4", total: 4 }, "ar"),
        ),
      );
    expect(await noHorizontalOverflow(page), "ar search overflow").toBe(true);
    await axe(page, "ar search results");

    await page.goto(`/ar/listings/${slug}`);
    await settled(page);
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    const hash = page.locator(`main code[title="${commit}"]`).first();
    await expect(hash).toHaveAttribute("dir", "ltr");
    await expect(hash).toHaveAttribute("aria-label", commit);
    expect((await hash.textContent())?.trim()).toBe(commit.slice(0, 7));
    const repos = page.locator("main dd.font-mono > [title]");
    expect(await repos.count(), "repository element").toBeGreaterThan(0);
    for (const repo of await repos.all()) {
      await expect(repo).toHaveAttribute("dir", "ltr");
      const label = (await repo.getAttribute("title")) ?? "";
      expect(label).toBeTruthy();
      expect(norm(await repo.textContent())).toBe(norm(label));
    }
    expect(await noHorizontalOverflow(page), "ar listing overflow").toBe(true);
    await axe(page, "ar listing detail");
    expect(w.errors).toEqual([]);
  } finally {
    await retireListings(db, token);
    await db.end({ timeout: 5 });
    await context.close();
  }
});

// ── 8. reflow at 200% zoom ──────────────────────────────────────────────────

const ZOOM_ROUTES = [
  { path: "/en/search", member: false, primary: "#pk-search-page-q" },
  { path: "/en/roadmaps", member: false, primary: null },
  { path: "/en/questions", member: false, primary: null },
  { path: "/en/member/interviews/history", member: true, primary: null },
] as const;

for (const route of ZOOM_ROUTES) {
  test(`${TITLE} ${route.path} at 200% zoom (640 CSS px, scale 2): no horizontal scroll, primary control reachable and visible`, async ({
    browser,
  }, testInfo) => {
    test.setTimeout(180_000);
    const context = await newContext(
      browser,
      testInfo.project.name,
      `zoom${route.path}`,
      { viewport: { width: 640, height: 400 }, deviceScaleFactor: 2 },
    );
    await stubModels(context);
    try {
      if (route.member) await seed(context, "zoom");
      const page = await context.newPage();
      const w = watch(page);
      await page.goto(route.path);
      await settled(page);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      expect(await noHorizontalOverflow(page), `${route.path} overflow`).toBe(
        true,
      );

      // Tab from the top until focus reaches the page's primary control
      // (the first focusable element in main unless one is named).
      await focusFromTop(page);
      let reached: FocusStop | null = null;
      for (let i = 0; i < 60; i += 1) {
        const stop = await focusStop(page);
        const match = route.primary
          ? await page
              .locator(route.primary)
              .evaluate((el) => el === document.activeElement)
              .catch(() => false)
          : Boolean(stop?.inMain);
        if (stop && match) {
          reached = stop;
          break;
        }
        await page.keyboard.press("Tab");
      }
      expect(reached, `${route.path} primary control by keyboard`).not.toBe(
        null,
      );
      const stop = reached as FocusStop;
      expect(stop.visible, stop.desc).toBe(true);
      expect(stop.width, stop.desc).toBeGreaterThan(1);
      expect(stop.left, stop.desc).toBeGreaterThanOrEqual(-1);
      expect(stop.right, stop.desc).toBeLessThanOrEqual(stop.viewportWidth + 1);
      expect(hasIndicator(stop), `${stop.desc} focus indicator`).toBe(true);
      expect(
        await noHorizontalOverflow(page),
        `${route.path} overflow after focus`,
      ).toBe(true);
      expect(w.errors).toEqual([]);
    } finally {
      await context.close();
    }
  });
}

// ── 9. reduced motion on the landing hero ───────────────────────────────────

test(`${TITLE} en landing hero sample report: no running animation under reduced motion, scores present as text`, async ({
  browser,
}, testInfo) => {
  test.setTimeout(180_000);
  const m = catalog("en");
  const context = await newContext(browser, testInfo.project.name, "motion");
  try {
    const page = await context.newPage();
    const w = watch(page);
    await page.goto("/en");
    await settled(page);
    expect(
      await page.evaluate(
        () => matchMedia("(prefers-reduced-motion: reduce)").matches,
      ),
    ).toBe(true);
    const report = page.locator("figure.pk-report").first();
    await expect(report).toBeVisible();
    // The evidence sweep is gated on no-preference: nothing is attached.
    expect(
      await report.evaluate((el) => el.getAnimations({ subtree: true }).length),
    ).toBe(0);
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            document
              .getAnimations()
              .filter((animation) => animation.playState === "running").length,
        ),
      )
      .toBe(0);

    // Hero mode system_design: correctness 3/4, communication 4/4, the
    // other two not assessed (LANDING_SAMPLE_REPORTS).
    const score = (n: number) =>
      icu(m.landing.demo.score, { score: String(n), max: "4" }, "en");
    // One <dl> row (term and scores) per rubric criterion.
    const row = (criterion: string) =>
      report.locator("dl > div").filter({
        has: page.locator("dt", {
          hasText: m.interview.rubric[criterion] as string,
        }),
      });
    await expect(row("correctness")).toContainText(
      m.interview.rubric.correctness,
    );
    await expect(row("correctness")).toContainText(score(3));
    await expect(row("communication")).toContainText(score(4));
    await expect(row("tradeoffs")).toContainText(m.interview.notAssessed);
    await expect(row("ai_fluency")).toContainText(m.interview.notAssessed);
    await expect(report).toContainText(m.landing.demo.label);
    expect(w.errors).toEqual([]);
  } finally {
    await context.close();
  }
});
