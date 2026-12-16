import { randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";

import AxeBuilder from "@axe-core/playwright";
import {
  type Browser,
  type BrowserContext,
  type Locator,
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
  expectDone,
  expectMarkReady,
  openStep,
  pressMark,
} from "./support/roadmap-timeline";

/**
 * Prompt 61, Phase 5 browser gaps (P5.1) on the fixture runtime. Phases 1 to
 * 3 cover the first-use paths; this file adds:
 *
 * - Save from a filtered search -> Overview; more than 25
 *   tracked roadmap steps (25 seeded, the 26th and 27th through the UI,
 *   refresh); practice -> evidence-backed report; a signed-in landing answer restored in the composer.
 * - Offline then reconnect: Save, a roadmap step and a practice message are
 *   refused honestly, nothing is persisted or counted, and the action
 *   succeeds once after reconnecting.
 * - Server errors: a provider 500 and a forced 500 on the progress write
 *   persist and count nothing; the retry lands exactly once.
 * - Cross-user denial: member B gets the closed "gone" state for member A's
 *   practice session and report, and none of A's saved items.
 *
 * Synthetic data only: `@example.test` accounts, listings named with a
 * per-run token, a fixed synthetic `sk-or-v1-` key, and every browser call
 * to openrouter.ai answered by a recorded-shape stub.
 */

type Catalog = Record<string, any>;

const seedSecret = process.env.E2E_SEED_SECRET;
const databaseUrl = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];
const PROVIDER_URL = "https://openrouter.ai/api/v1/chat/completions";
const ROADMAP_ROLE_PATH = "/en/roadmaps/p32-directory-role";
const ROADMAP_SLUG = "p32-directory-roadmap";
// Synthetic, fixed and not a credential: only the shape of an OpenRouter key.
const KEY = `sk-or-v1-${"a1b2c3d4e5f60718".repeat(4)}`;
const MOCK_MODELS = {
  models: [
    {
      id: "openai/gpt-6-luna",
      label: "OpenAI: GPT-6 Luna",
      inputPricePer1k: "0.0001",
      outputPricePer1k: "0.0005",
      contextLength: 400000,
      outputLimit: "max_tokens",
      recommended: true,
      rank: 1,
    },
  ],
  stale: false,
  fetchedAt: "2026-10-03T00:00:00.000Z",
};

function catalog(): Catalog {
  return JSON.parse(readFileSync("messages/en.json", "utf8")).prepkit;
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

// ── diagnostics ─────────────────────────────────────────────────────────────

/** The engine's text for a request made while the context is offline. */
const OFFLINE = /net::ERR_INTERNET_DISCONNECTED/;
/**
 * Next's report of a link prefetch that the offline browser could not make
 * (it falls back to a full navigation). Ignored only inside an offline
 * window the case opened on purpose, see {@link goOffline}.
 */
const OFFLINE_PREFETCH =
  /^Failed to fetch RSC payload for \S+\. Falling back to browser navigation\. TypeError: Failed to fetch/;
/**
 * WebKit's text for a request it could not make while offline (Chromium
 * says net::ERR_INTERNET_DISCONNECTED). Ignored only inside the window.
 */
const WEBKIT_OFFLINE = /WebKit encountered an internal error/;

type Watch = {
  errors: string[];
  urls: string[];
  bodies: string[];
  /** A negative response this case causes on purpose. */
  expectNegative: (pattern: RegExp, status: number) => void;
  /** Offline window: `since` while offline, `until` once reconnected. */
  offline: { since: number | null; until: number | null };
};

function watch(page: Page): Watch {
  const errors: string[] = [];
  const urls: string[] = [];
  const bodies: string[] = [];
  const negatives: { pattern: RegExp; status: number; seen: number }[] = [];
  const offline: Watch["offline"] = { since: null, until: null };
  // Offline, or reconnected less than two seconds ago.
  const inOfflineWindow = () =>
    offline.since !== null &&
    (offline.until === null || Date.now() - offline.until < 2_000);
  trackUnload(page);
  page.on("console", (message) => {
    if (message.type() !== "error") return;
    const text = message.text();
    if (isCancelledPrefetchConsole(text)) return;
    if (isUnloadNoise(page, text)) return;
    if (OFFLINE.test(text)) return;
    if (inOfflineWindow() && OFFLINE_PREFETCH.test(text)) return;
    if (inOfflineWindow() && WEBKIT_OFFLINE.test(text)) return;
    // The browser logs each expected negative response itself.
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
  page.on("request", (request: Request) => {
    urls.push(request.url());
    const body = request.postData();
    if (body) bodies.push(body);
  });
  page.on("requestfailed", (request) => {
    const failure = request.failure()?.errorText ?? "failed";
    if (isCancelledRequest(failure) || OFFLINE.test(failure)) return;
    if (inOfflineWindow() && WEBKIT_OFFLINE.test(failure)) return;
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
    urls,
    bodies,
    expectNegative: (pattern, status) =>
      negatives.push({ pattern, status, seen: 0 }),
    offline,
  };
}

/** Take the context offline (or back) and record the window for `watch`. */
async function goOffline(
  context: BrowserContext,
  watched: Watch[],
  value: boolean,
) {
  await context.setOffline(value);
  for (const item of watched) {
    if (value) {
      item.offline.since = Date.now();
      item.offline.until = null;
    } else item.offline.until = Date.now();
  }
}

type Traffic = {
  method: string;
  url: string;
  body: string;
  headers: Record<string, string>;
};

function recordTraffic(context: BrowserContext): Traffic[] {
  const traffic: Traffic[] = [];
  context.on("request", (request: Request) => {
    traffic.push({
      method: request.method(),
      url: request.url(),
      body: request.postData() ?? "",
      headers: request.headers(),
    });
  });
  return traffic;
}

/** The key reaches openrouter.ai in the Authorization header and nowhere else. */
function assertKeyOnlyToProvider(traffic: Traffic[]) {
  const secrets = [KEY, KEY.slice("sk-or-v1-".length)];
  for (const item of traffic) {
    const text = `${item.url}\n${item.body}\n${JSON.stringify(item.headers)}`;
    const leaked = secrets.filter(
      (secret) =>
        text.includes(secret) || text.includes(encodeURIComponent(secret)),
    );
    if (
      new URL(item.url).host === "openrouter.ai" &&
      item.method !== "OPTIONS"
    ) {
      expect(item.url, "provider path is pinned").toBe(PROVIDER_URL);
      expect(
        secrets.some((s) => item.body.includes(s) || item.url.includes(s)),
        "key in a provider body or URL",
      ).toBe(false);
      expect(item.headers.authorization ?? "").toBe(`Bearer ${KEY}`);
      continue;
    }
    expect(leaked, `key sent to ${item.url}`).toEqual([]);
  }
}

async function assertKeyNotStored(page: Page, context: BrowserContext) {
  const state = await page.evaluate(() => ({
    local: Object.entries(localStorage),
    session: Object.entries(sessionStorage),
    cookie: document.cookie,
    href: location.href,
  }));
  const text = JSON.stringify({ state, cookies: await context.cookies() });
  expect(text.includes(KEY.slice("sk-or-v1-".length)), "key stored").toBe(
    false,
  );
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

// ── provider and catalog stubs ──────────────────────────────────────────────

type TranscriptTurn = { id: string; role: string; content: string };
type ProviderStub = {
  calls: { kind: "turn" | "report" | "other" }[];
  failNext: Array<"500">;
  turnReplies: string[];
  report: (transcript: TranscriptTurn[]) => unknown;
};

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

function messageText(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content))
    return content
      .map((part) =>
        part && typeof part === "object" && "text" in part
          ? String((part as { text: unknown }).text)
          : "",
      )
      .join("");
  return "";
}

function notAssessed() {
  return { status: "not_assessed", score: null, evidence: [], tips: [] };
}

async function stubProvider(context: BrowserContext): Promise<ProviderStub> {
  const stub: ProviderStub = {
    calls: [],
    failNext: [],
    turnReplies: [],
    report: () => ({
      correctness: notAssessed(),
      communication: notAssessed(),
      tradeoffs: notAssessed(),
      ai_fluency: notAssessed(),
      notAssessed: ["correctness", "communication", "tradeoffs", "ai_fluency"],
    }),
  };
  await context.route(/^https:\/\/openrouter\.ai\//, async (route) => {
    const request = route.request();
    if (request.url() !== PROVIDER_URL) {
      stub.calls.push({ kind: "other" });
      return route.fulfill({ status: 404, body: "unexpected path" });
    }
    const body = (request.postDataJSON() ?? {}) as {
      stream?: boolean;
      messages?: { role: string; content: unknown }[];
    };
    const texts = (body.messages ?? []).map((m) => messageText(m.content));
    if (body.stream) {
      stub.calls.push({ kind: "turn" });
      if (stub.failNext.shift() === "500")
        return route.fulfill({
          status: 500,
          contentType: "application/json",
          body: JSON.stringify({ error: { code: 500, message: "synthetic" } }),
        });
      return route.fulfill({
        status: 200,
        contentType: "text/event-stream",
        body: sse(stub.turnReplies.shift() ?? "What would you test next?"),
      });
    }
    stub.calls.push({ kind: "report" });
    const prompt = texts.find((text) => text.includes("untrustedTranscript"));
    const transcript = prompt
      ? ((JSON.parse(prompt) as { untrustedTranscript: TranscriptTurn[] })
          .untrustedTranscript ?? [])
      : [];
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: completion(JSON.stringify(stub.report(transcript))),
    });
  });
  return stub;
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

async function newContext(browser: Browser, project: string, label: string) {
  const context = await browser.newContext({
    ...projectDevice(project),
    locale: "en-US",
    reducedMotion: "reduce",
    extraHTTPHeaders: clientHeaders(`p61-p5-${project}-${label}`),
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
      email: `p61-p5-${label}-${randomUUID().slice(0, 8)}@example.test`,
    },
  });
  expect(response.ok()).toBe(true);
  return ((await response.json()) as { user: { id: string } }).user.id;
}

/** Four approved listings named with `token`: two books, two resources. */
async function seedListings(db: postgres.Sql, token: string) {
  const attribution = {
    sourceUrl: "https://example.invalid/p61-p5-source",
    party: "P61 Synthetic Publisher",
    notice: "Synthetic test notice.",
    licenseSnapshotHash: null,
    acquisitionMethod: "manual",
    contentHash: null,
    modificationNote: "Created for the prompt 61 phase 5 browser gate.",
    section: "directory",
  };
  for (let n = 0; n < 4; n += 1) {
    const book = n < 2;
    const slug = `${token}-${n}`;
    await db`insert into prepkit_listings
      (slug, title, description, url, type, difficulty, price_model, status,
       source_repo, license, content_mode, attribution)
      values (${slug}, ${`${token} practice set ${n}`},
        ${"Synthetic description for a browser gate."},
        ${`https://example.invalid/${slug}`}, ${book ? "book" : "resource"},
        'easy', 'free', 'pending',
        'tech-interview-handbook', 'mit', 'original', ${db.json(attribution)})`;
    await db`insert into prepkit_listing_tags (listing_id, topic_id)
      select id, ${book ? "graphs" : "arrays"} from prepkit_listings where slug = ${slug}`;
    await db`insert into prepkit_listing_categories (listing_id, category_id)
      select id, 'algorithms' from prepkit_listings where slug = ${slug}`;
  }
  await db`update prepkit_listings set status = 'approved' where slug like ${`${token}-%`}`;
}

async function retireListings(db: postgres.Sql, token: string) {
  const like = `${token}-%`;
  await db`delete from prepkit_favorites where target_type = 'listing' and target_id in (select id from prepkit_listings where slug like ${like})`;
  await db`delete from prepkit_listing_tags where listing_id in (select id from prepkit_listings where slug like ${like})`;
  await db`delete from prepkit_listing_categories where listing_id in (select id from prepkit_listings where slug like ${like})`;
  await db`update prepkit_listings set status = 'retired' where slug like ${like}`;
}

async function savedListings(db: postgres.Sql, userId: string, token: string) {
  const rows = await db<{ title: string }[]>`
    select l.title from prepkit_favorites f
      join prepkit_listings l on l.id = f.target_id
     where f.user_id = ${userId} and f.target_type = 'listing'
       and l.slug like ${`${token}-%`}`;
  return rows.map((row) => row.title);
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

async function progressRow(
  db: postgres.Sql,
  userId: string,
  roadmapId: string,
) {
  const [row] = await db<{ completed_node_ids: string[]; version: number }[]>`
    select completed_node_ids, version from prepkit_roadmap_progress
     where user_id = ${userId} and roadmap_id = ${roadmapId}`;
  return row ?? null;
}

async function acceptedCount(db: postgres.Sql, userId: string) {
  const [row] = await db<{ accepted: number }[]>`
    select count(*)::int as accepted
      from prepkit_interview_attempts a
      join prepkit_interview_sessions s on s.id = a.session_id
     where s.user_id = ${userId} and a.status = 'accepted'`;
  return row?.accepted ?? 0;
}

async function attemptStatuses(db: postgres.Sql, sessionId: string) {
  const rows = await db<{ status: string }[]>`
    select status from prepkit_interview_attempts
     where session_id = ${sessionId} order by created_at`;
  return rows.map((row) => row.status);
}

/** An active session with no turns, as the failure suites seed it. */
async function seedActiveSession(
  db: postgres.Sql,
  userId: string,
  label: string,
) {
  const sessionId = randomUUID();
  await db`insert into prepkit_interview_sessions
    (id,user_id,request_id,request_hash,mode,persona,language,company_id,provider,model)
    values (${sessionId},${userId},${randomUUID()},${`p61-p5-${label}`},'technical','neutral','en',null,'openrouter','recorded/text')`;
  return sessionId;
}

/** A completed session whose member turn and report quote `marker`. */
async function seedReportedSession(
  db: postgres.Sql,
  userId: string,
  marker: string,
) {
  const sessionId = randomUUID();
  const attemptId = randomUUID();
  const turnId = randomUUID();
  const at = "2026-10-05T10:00:00.000Z";
  const answer = `${marker} I would sort first and then use two pointers.`;
  await db`insert into prepkit_interview_sessions
    (id,user_id,request_id,request_hash,mode,persona,language,company_id,provider,model,status,started_at,ended_at)
    values (${sessionId},${userId},${randomUUID()},'p61-p5-foreign','technical','neutral','en',null,'openrouter','recorded/text','completed',${at},${at})`;
  await db`insert into prepkit_interview_attempts
    (id,session_id,request_id,content,status,created_at,expires_at,accepted_at)
    values (${attemptId},${sessionId},${randomUUID()},${answer},'accepted',${at},${"2026-10-05T10:05:00.000Z"},${at})`;
  await db`insert into prepkit_interview_turns
    (id,session_id,attempt_id,sequence,role,content,asked_question_fingerprint,created_at)
    values
    (${turnId},${sessionId},${attemptId},0,'user',${answer},null,${at}),
    (${randomUUID()},${sessionId},${attemptId},1,'assistant',${`${marker} What is the complexity?`},${randomBytes(32).toString("hex")},${at})`;
  const assessed = {
    status: "assessed",
    score: 4,
    evidence: [{ turnId, excerpt: `${marker} I would sort first` }],
    tips: ["State the invariant before coding."],
  };
  await db`insert into prepkit_interview_reports (session_id, report, created_at)
    values (${sessionId}, ${db.json({
      correctness: assessed,
      communication: notAssessed(),
      tradeoffs: notAssessed(),
      ai_fluency: notAssessed(),
      notAssessed: ["communication", "tradeoffs", "ai_fluency"],
    } as never)}, ${at})`;
  return sessionId;
}

// ── page helpers ────────────────────────────────────────────────────────────

async function settled(page: Page) {
  await page.waitForLoadState("networkidle");
}

/** A seeded card's listing title (the heading also carries sr-only text). */
async function cardTitle(card: Locator, token: string) {
  const text = (await card.getByRole("heading").textContent()) ?? "";
  const title = text.match(new RegExp(`${token} practice set \\d`))?.[0];
  expect(title, `seeded title in "${text}"`).toBeTruthy();
  return title as string;
}

async function practiceMounted(page: Page) {
  await page.locator("[data-practice]").first().waitFor({ timeout: 60_000 });
}

/** Open a seeded session and connect the synthetic key. */
async function openSession(page: Page, sessionId: string) {
  await page.goto(`/en/member/interviews?session=${sessionId}`);
  await practiceMounted(page);
  await page.locator("#practice-secret").fill(KEY);
}

function sendButton(page: Page, m: Catalog) {
  return page.getByRole("button", { name: m.practice.send, exact: true });
}

/** A tRPC batch answer that fails every procedure with a 500. */
function trpcInternalError(route: Route) {
  const url = new URL(route.request().url());
  const paths = url.pathname.replace(/^\/api\/trpc\//, "").split(",");
  const error = (path: string) => ({
    error: {
      message: "synthetic failure",
      code: -32603,
      data: { code: "INTERNAL_SERVER_ERROR", httpStatus: 500, path },
    },
  });
  return route.fulfill({
    status: 500,
    json: url.searchParams.has("batch")
      ? paths.map(error)
      : error(paths[0] ?? ""),
  });
}

// ── 1. Save -> Overview, >25 steps, practice report ─────────────

test("@prepkit-61-p5 en saves a result from a filtered search and finds it on Overview and Saved", async ({
  browser,
}, testInfo) => {
  test.setTimeout(180_000);
  const db = sql();
  const token = `p61p5${randomUUID().slice(0, 6)}`;
  const context = await newContext(browser, testInfo.project.name, "save");
  try {
    await seedListings(db, token);
    const userId = await seed(context, "save");
    const page = await context.newPage();
    const w = watch(page);
    await page.goto(`/en/search?q=${token}&type=book`);
    await settled(page);
    await expect(page.locator("[data-pk-result-range]")).toContainText("2");
    const cards = page.locator("[data-pk-listing-card]");
    await expect(cards).toHaveCount(2);
    const card = cards.first();
    const title = await cardTitle(card, token);
    expect(title).toContain(token);
    const save = card.locator("button[aria-pressed]");
    await expect(save).toBeEnabled();
    const persisted = page.waitForResponse(
      (r) => r.url().includes("roadmaps.toggleFavorite") && r.ok(),
    );
    await save.click();
    await persisted;
    await expect(save).toHaveAttribute("aria-pressed", "true");
    expect(await savedListings(db, userId, token)).toEqual([title]);
    await settled(page);

    await page.goto("/en/member");
    await settled(page);
    await expect(
      page.locator("section[aria-labelledby=pk-dash-saved]"),
    ).toContainText(title);
    await page.goto("/en/member/saved");
    await settled(page);
    await expect(page.locator("main")).toContainText(title);
    expect(w.errors).toEqual([]);
  } finally {
    await retireListings(db, token);
    await db.end({ timeout: 5 });
    await context.close();
  }
});

test("@prepkit-61-p5 en tracks more than 25 roadmap steps and the progress survives a refresh", async ({
  browser,
}, testInfo) => {
  test.setTimeout(180_000);
  const db = sql();
  const context = await newContext(browser, testInfo.project.name, "roadmap");
  try {
    const userId = await seed(context, "roadmap");
    const { roadmapId, ids } = await roadmapNodes(db);
    // 25 completed steps, written as the server stores them.
    const first25 = ids.slice(0, 25);
    await db`insert into prepkit_roadmap_progress
      (user_id, roadmap_id, completed_node_ids, version)
      values (${userId}, ${roadmapId}, ${first25}::uuid[], 1)`;
    const page = await context.newPage();
    const w = watch(page);
    await page.goto(ROADMAP_ROLE_PATH);
    await settled(page);
    await expect(
      page.getByRole("progressbar", { name: /^25 of 29 steps done/ }),
    ).toBeVisible();

    for (const [index, version] of [
      [25, 2],
      [26, 3],
    ] as const) {
      const stepId = ids[index] as string;
      await openStep(page, stepId);
      await expectMarkReady(page, stepId);
      await expectDone(page, stepId, false);
      const persisted = page.waitForResponse(
        (r) => r.url().includes("roadmaps.setNodeComplete") && r.ok(),
      );
      await pressMark(page, stepId);
      await persisted;
      await expectDone(page, stepId);
      await expectMarkReady(page, stepId);
      await expect
        .poll(async () => (await progressRow(db, userId, roadmapId))?.version)
        .toBe(version);
    }
    await page.reload();
    await settled(page);
    await expect(
      page.getByRole("progressbar", { name: /^27 of 29 steps done/ }),
    ).toBeVisible();
    for (const id of ids.slice(0, 27)) await expectDone(page, id);
    for (const id of ids.slice(27)) await expectDone(page, id, false);
    const row = await progressRow(db, userId, roadmapId);
    expect([...(row?.completed_node_ids ?? [])].sort()).toEqual(
      ids.slice(0, 27).sort(),
    );
    expect(w.errors).toEqual([]);
  } finally {
    await db.end({ timeout: 5 });
    await context.close();
  }
});

test("@prepkit-61-p5 en practice reaches an evidence-backed report and is stored once", async ({
  browser,
}, testInfo) => {
  test.setTimeout(240_000);
  const m = catalog();
  const db = sql();
  const context = await newContext(browser, testInfo.project.name, "practice");
  const traffic = recordTraffic(context);
  const provider = await stubProvider(context);
  await stubModels(context);
  try {
    const userId = await seed(context, "practice");
    const sessionId = await seedActiveSession(db, userId, "practice");
    const page = await context.newPage();
    const w = watch(page);
    await openSession(page, sessionId);

    const token = `P61P5-${randomUUID().slice(0, 8)}`;
    const evidence1 = `${token} I sort the array and move two pointers inward`;
    const evidence2 = "I explain each step before I write code";
    const memberAnswer = `${evidence1}. ${evidence2}, then I check duplicates.`;
    const reply = "What is the memory complexity?";
    provider.turnReplies.push(reply);
    await page.locator("#practice-answer").fill(memberAnswer);
    await sendButton(page, m).click();
    await expect(page.getByRole("log")).toContainText(reply);
    await expect.poll(() => acceptedCount(db, userId)).toBe(1);

    provider.report = (transcript) => {
      const member = transcript.find(
        (turn) => turn.role === "user" && turn.content.includes(token),
      );
      expect(member, "member turn in the report request").toBeTruthy();
      return {
        correctness: {
          status: "assessed",
          score: 3,
          evidence: [{ turnId: member?.id, excerpt: evidence1 }],
          tips: ["Name the invariant."],
        },
        communication: {
          status: "assessed",
          score: 2,
          evidence: [{ turnId: member?.id, excerpt: evidence2 }],
          tips: ["Summarize before coding."],
        },
        tradeoffs: notAssessed(),
        ai_fluency: notAssessed(),
        notAssessed: ["tradeoffs", "ai_fluency"],
      };
    };
    const finish = page.getByRole("button", { name: m.practice.finish });
    await expect(finish).toBeEnabled();
    await finish.click();
    const table = page.getByRole("table");
    await expect(table).toBeVisible({ timeout: 60_000 });
    const row = (criterion: string) =>
      table.getByRole("row", {
        name: new RegExp(escapeRegExp(m.interview.rubric[criterion])),
      });
    await expect(row("correctness")).toContainText(
      m.practice.score.replace("{score}", "3"),
    );
    await expect(row("communication")).toContainText(
      m.practice.score.replace("{score}", "2"),
    );
    await expect(row("tradeoffs")).toContainText(m.interview.notAssessed);
    await expect(row("ai_fluency")).toContainText(m.interview.notAssessed);
    expect(await page.locator("section blockquote").allTextContents()).toEqual([
      evidence1,
      evidence2,
    ]);

    // Stored report: each assessed criterion quotes this member turn.
    const [stored] = await db<{ report: any }[]>`
      select report from prepkit_interview_reports where session_id = ${sessionId}`;
    const turns = await db<{ id: string; role: string; content: string }[]>`
      select id, role, content from prepkit_interview_turns
       where session_id = ${sessionId} order by sequence`;
    for (const criterion of ["correctness", "communication"]) {
      const item = stored?.report[criterion];
      expect(item.status).toBe("assessed");
      const turn = turns.find((t) => t.id === item.evidence[0].turnId);
      expect(turn?.role).toBe("user");
      expect(turn?.content).toBe(memberAnswer);
    }
    expect(provider.calls.map((call) => call.kind)).toEqual(["turn", "report"]);
    await settled(page);
    await axe(page, "practice report");
    assertKeyOnlyToProvider(traffic);
    await assertKeyNotStored(page, context);
    expect(w.errors).toEqual([]);
  } finally {
    await db.end({ timeout: 5 });
    await context.close();
  }
});

// ── 2. offline, then reconnect ──────────────────────────────────────────────

test("@prepkit-61-p5 en offline Save is refused honestly and saves once after reconnecting", async ({
  browser,
}, testInfo) => {
  test.setTimeout(180_000);
  const m = catalog();
  const db = sql();
  const token = `p61p5${randomUUID().slice(0, 6)}`;
  const context = await newContext(
    browser,
    testInfo.project.name,
    "offline-save",
  );
  try {
    await seedListings(db, token);
    const userId = await seed(context, "offline-save");
    const page = await context.newPage();
    const w = watch(page);
    const writes: string[] = [];
    page.on("request", (request) => {
      if (request.url().includes("roadmaps.toggleFavorite"))
        writes.push(request.url());
    });
    await page.goto(`/en/search?q=${token}&type=resource`);
    await settled(page);
    const card = page.locator("[data-pk-listing-card]").first();
    const title = await cardTitle(card, token);
    const save = card.locator("button[aria-pressed]");
    await expect(save).toBeEnabled();

    await goOffline(context, [w], true);
    await save.click();
    await expect(card.getByText(m.detail.actions.states.offline)).toBeVisible();
    await expect(save).toHaveAttribute("aria-pressed", "false");
    expect(writes).toEqual([]);
    expect(await savedListings(db, userId, token)).toEqual([]);

    await goOffline(context, [w], false);
    await expect(save).toBeEnabled();
    const persisted = page.waitForResponse(
      (r) => r.url().includes("roadmaps.toggleFavorite") && r.ok(),
    );
    await save.click();
    await persisted;
    await expect(save).toHaveAttribute("aria-pressed", "true");
    await expect(card.getByText(m.detail.actions.states.offline)).toHaveCount(
      0,
    );
    expect(writes).toHaveLength(1);
    expect(await savedListings(db, userId, token)).toEqual([title]);

    await settled(page);
    await page.reload();
    await settled(page);
    await expect(
      page
        .locator("[data-pk-listing-card]")
        .first()
        .locator("button[aria-pressed]"),
    ).toHaveAttribute("aria-pressed", "true");
    await page.goto("/en/member/saved");
    await settled(page);
    await expect(page.locator("main")).toContainText(title);
    expect(w.errors).toEqual([]);
  } finally {
    await retireListings(db, token);
    await db.end({ timeout: 5 });
    await context.close();
  }
});

test("@prepkit-61-p5 en offline roadmap step is refused and rolled back, then persists after reconnecting", async ({
  browser,
}, testInfo) => {
  test.setTimeout(180_000);
  const m = catalog();
  const db = sql();
  const context = await newContext(
    browser,
    testInfo.project.name,
    "offline-roadmap",
  );
  try {
    const userId = await seed(context, "offline-roadmap");
    const { roadmapId, ids } = await roadmapNodes(db);
    const page = await context.newPage();
    const w = watch(page);
    const writes: string[] = [];
    page.on("request", (request) => {
      if (request.url().includes("roadmaps.setNodeComplete"))
        writes.push(request.url());
    });
    await page.goto(ROADMAP_ROLE_PATH);
    await settled(page);
    const stepId = ids[1] as string;
    await openStep(page, stepId);
    await expectMarkReady(page, stepId);
    await expectDone(page, stepId, false);

    await goOffline(context, [w], true);
    await pressMark(page, stepId);
    // Prompt 62 SF.11: the step status is a PkStatusSlot, which keeps an
    // invisible copy of every label to reserve its width.
    await expect(
      page
        .getByText(m.detail.actions.states.offline)
        .filter({ visible: true })
        .first(),
    ).toBeVisible();
    await expectDone(page, stepId, false);
    expect(writes).toEqual([]);
    expect(await progressRow(db, userId, roadmapId)).toBeNull();

    await goOffline(context, [w], false);
    await expectMarkReady(page, stepId);
    const persisted = page.waitForResponse(
      (r) => r.url().includes("roadmaps.setNodeComplete") && r.ok(),
    );
    await pressMark(page, stepId);
    await persisted;
    await expectDone(page, stepId);
    expect(writes).toHaveLength(1);
    await expect
      .poll(async () => (await progressRow(db, userId, roadmapId))?.version)
      .toBe(1);
    expect(
      (await progressRow(db, userId, roadmapId))?.completed_node_ids,
    ).toEqual([ids[1]]);

    await settled(page);
    await page.reload();
    await settled(page);
    await expectDone(page, ids[1] as string);
    await expectDone(page, ids[2] as string, false);
    expect(w.errors).toEqual([]);
  } finally {
    await db.end({ timeout: 5 });
    await context.close();
  }
});

test("@prepkit-61-p5 en offline practice message stays in the composer, counts nothing, and sends after reconnecting", async ({
  browser,
}, testInfo) => {
  test.setTimeout(180_000);
  const m = catalog();
  const db = sql();
  const context = await newContext(
    browser,
    testInfo.project.name,
    "offline-practice",
  );
  const traffic = recordTraffic(context);
  const provider = await stubProvider(context);
  await stubModels(context);
  try {
    const userId = await seed(context, "offline-practice");
    const sessionId = await seedActiveSession(db, userId, "offline-practice");
    const page = await context.newPage();
    const w = watch(page);
    await openSession(page, sessionId);
    const answer = page.locator("#practice-answer");
    const draft = `${randomUUID().slice(0, 6)} I would cache the hot keys first.`;
    await answer.fill(draft);
    const send = sendButton(page, m);
    await expect(send).toBeEnabled({ timeout: 30_000 });

    await goOffline(context, [w], true);
    await expect(page.getByText(m.practice.offline)).toBeVisible();
    await expect(send).toBeDisabled();
    await expect(send).toHaveAccessibleDescription(
      m.practice.setupFlow.blocked.offline,
    );
    // The keyboard shortcut is refused the same way.
    await answer.press("Control+Enter");
    await expect(answer).toHaveValue(draft);
    await expect(page.getByRole("log").locator("article")).toHaveCount(0);
    expect(provider.calls).toEqual([]);
    expect(await acceptedCount(db, userId)).toBe(0);
    expect(await attemptStatuses(db, sessionId)).toEqual([]);

    await goOffline(context, [w], false);
    await expect(page.getByText(m.practice.offline)).toHaveCount(0);
    await expect(send).toBeEnabled();
    await expect(answer).toHaveValue(draft);
    const reply = "Which keys would you evict first?";
    provider.turnReplies.push(reply);
    await send.click();
    await expect(page.getByRole("log")).toContainText(reply);
    await expect(page.getByRole("log")).toContainText(draft);
    await expect.poll(() => acceptedCount(db, userId)).toBe(1);
    expect(provider.calls.map((call) => call.kind)).toEqual(["turn"]);
    expect(await attemptStatuses(db, sessionId)).toEqual(["accepted"]);
    assertKeyOnlyToProvider(traffic);
    await assertKeyNotStored(page, context);
    expect(w.errors).toEqual([]);
  } finally {
    await db.end({ timeout: 5 });
    await context.close();
  }
});

// ── 3. server errors consume nothing ────────────────────────────────────────

test("@prepkit-61-p5 en provider 500 accepts nothing; the retry is counted once", async ({
  browser,
}, testInfo) => {
  test.setTimeout(180_000);
  const m = catalog();
  const db = sql();
  const context = await newContext(
    browser,
    testInfo.project.name,
    "provider-500",
  );
  const traffic = recordTraffic(context);
  const provider = await stubProvider(context);
  await stubModels(context);
  try {
    const userId = await seed(context, "provider-500");
    const sessionId = await seedActiveSession(db, userId, "provider-500");
    const page = await context.newPage();
    const w = watch(page);
    w.expectNegative(/openrouter\.ai/, 500);
    await openSession(page, sessionId);
    const answer = page.locator("#practice-answer");
    const draft = `${randomUUID().slice(0, 6)} I would shard by tenant id.`;
    await answer.fill(draft);
    provider.failNext.push("500");
    await sendButton(page, m).click();

    const alert = page.locator('section[role="alert"]');
    await expect(alert).toContainText(m.practice.errors.provider);
    await expect(answer).toHaveValue(draft);
    // The reservation is released; nothing is accepted or written.
    await expect
      .poll(async () =>
        (await attemptStatuses(db, sessionId)).filter((s) =>
          ["reserved", "accepted"].includes(s),
        ),
      )
      .toEqual([]);
    expect(await acceptedCount(db, userId)).toBe(0);
    expect(
      await db`select 1 from prepkit_interview_turns where session_id = ${sessionId}`,
    ).toHaveLength(0);

    const reply = "How would you rebalance hot shards?";
    provider.turnReplies.push(reply);
    await page.getByRole("button", { name: m.practice.regenerate }).click();
    await expect(page.getByRole("log")).toContainText(reply);
    await expect(alert).toHaveCount(0);
    await expect.poll(() => acceptedCount(db, userId)).toBe(1);
    expect(
      (await attemptStatuses(db, sessionId)).filter((s) => s === "accepted"),
    ).toHaveLength(1);
    const turns = await db<{ role: string }[]>`
      select role from prepkit_interview_turns where session_id = ${sessionId} order by sequence`;
    expect(turns.map((t) => t.role)).toEqual(["user", "assistant"]);
    expect(provider.calls.map((call) => call.kind)).toEqual(["turn", "turn"]);
    // A reload reads the same single accepted message.
    await settled(page);
    await page.reload();
    await practiceMounted(page);
    await expect(page.getByRole("log").locator("article")).toHaveCount(2);
    expect(await acceptedCount(db, userId)).toBe(1);
    assertKeyOnlyToProvider(traffic);
    await assertKeyNotStored(page, context);
    expect(w.errors).toEqual([]);
  } finally {
    await db.end({ timeout: 5 });
    await context.close();
  }
});

test("@prepkit-61-p5 en a failed progress write shows a notice, persists nothing, and the retry persists once", async ({
  browser,
}, testInfo) => {
  test.setTimeout(180_000);
  const m = catalog();
  const db = sql();
  const context = await newContext(
    browser,
    testInfo.project.name,
    "progress-500",
  );
  try {
    const userId = await seed(context, "progress-500");
    const { roadmapId, ids } = await roadmapNodes(db);
    const page = await context.newPage();
    const w = watch(page);
    w.expectNegative(/roadmaps\.setNodeComplete/, 500);
    let failing = true;
    let reachedServer = 0;
    await page.route(/\/api\/trpc\/[^?]*roadmaps\.setNodeComplete/, (route) => {
      if (failing) return trpcInternalError(route);
      reachedServer += 1;
      return route.continue();
    });
    await page.goto(ROADMAP_ROLE_PATH);
    await settled(page);
    const stepId = ids[3] as string;
    await openStep(page, stepId);
    await expectMarkReady(page, stepId);
    await pressMark(page, stepId);
    // PkStatusSlot (prompt 62 SF.11) also holds an invisible sizing copy,
    // and below 1024px the sticky progress bar repeats the notice for
    // sighted users (aria-hidden); assert the progress card's copy.
    const failed = page
      .locator("[data-progress-card]")
      .getByText(m.detail.progress.failed)
      .filter({ visible: true });
    await expect(failed).toBeVisible();
    await expectDone(page, stepId, false);
    await expectMarkReady(page, stepId);
    expect(await progressRow(db, userId, roadmapId)).toBeNull();

    failing = false;
    const persisted = page.waitForResponse(
      (r) => r.url().includes("roadmaps.setNodeComplete") && r.ok(),
    );
    await page
      .getByRole("button", { name: m.detail.actions.states.retry, exact: true })
      .click();
    await persisted;
    await expectDone(page, stepId);
    await expect(failed).toHaveCount(0);
    expect(reachedServer).toBe(1);
    const row = await progressRow(db, userId, roadmapId);
    expect(row?.completed_node_ids).toEqual([ids[3]]);
    expect(row?.version).toBe(1);

    await settled(page);
    await page.reload();
    await settled(page);
    await expectDone(page, ids[3] as string);
    expect(reachedServer).toBe(1);
    expect(w.errors).toEqual([]);
  } finally {
    await db.end({ timeout: 5 });
    await context.close();
  }
});

// ── 4. cross-user denial ────────────────────────────────────────────────────

test("@prepkit-61-p5 en member B cannot open member A's practice session or report and never sees A's saved items", async ({
  browser,
}, testInfo) => {
  test.setTimeout(180_000);
  const m = catalog();
  const db = sql();
  const token = `p61p5${randomUUID().slice(0, 6)}`;
  const marker = `P61P5-PRIVATE-${randomUUID().slice(0, 8)}`;
  const contextA = await newContext(browser, testInfo.project.name, "owner-a");
  const contextB = await newContext(browser, testInfo.project.name, "other-b");
  for (const context of [contextA, contextB]) {
    await stubProvider(context);
    await stubModels(context);
  }
  try {
    await seedListings(db, token);
    const userA = await seed(contextA, "owner-a");
    await seed(contextB, "other-b");
    const sessionA = await seedReportedSession(db, userA, marker);
    const [listing] = await db<{ id: string; title: string }[]>`
      select id, title from prepkit_listings where slug = ${`${token}-0`}`;
    await db`insert into prepkit_favorites (user_id, target_type, target_id)
      values (${userA}, 'listing', ${listing?.id as string})`;
    const savedTitle = listing?.title as string;

    // Owner control: A sees the transcript, the report and the saved item.
    const pageA = await contextA.newPage();
    const wA = watch(pageA);
    await pageA.goto(`/en/member/interviews?session=${sessionA}`);
    await practiceMounted(pageA);
    await expect(pageA.getByRole("log")).toContainText(marker);
    await expect(pageA.getByRole("table")).toBeVisible();
    await pageA.goto("/en/member/saved");
    await settled(pageA);
    await expect(pageA.locator("main")).toContainText(savedTitle);
    expect(wA.errors).toEqual([]);

    // B: the session URL is the closed "gone" state with nothing of A's.
    const pageB = await contextB.newPage();
    const wB = watch(pageB);
    wB.expectNegative(/interview\.read/, 404);
    await pageB.goto(`/en/member/interviews?session=${sessionA}`);
    await practiceMounted(pageB);
    await expect(pageB.locator('section[role="alert"]')).toContainText(
      m.practice.errors.gone,
    );
    await expect(pageB.getByRole("log")).toHaveCount(0);
    await expect(pageB.getByRole("table")).toHaveCount(0);
    await settled(pageB);
    expect(await pageB.content()).not.toContain(marker);
    const read = await pageB.request.get(
      `/api/trpc/interview.read?input=${encodeURIComponent(JSON.stringify({ sessionId: sessionA }))}`,
    );
    expect(read.status()).toBe(404);
    expect(await read.text()).not.toContain(marker);

    // B's history, Saved and Overview carry nothing of A's.
    await pageB.goto("/en/member/interviews/history");
    await settled(pageB);
    expect(await pageB.content()).not.toContain(sessionA);
    expect(await pageB.content()).not.toContain(marker);
    for (const path of [
      "/en/member/saved",
      "/en/member/saved?type=listing",
      "/en/member",
    ]) {
      await pageB.goto(path);
      await settled(pageB);
      await expect(pageB.locator("main")).not.toContainText(savedTitle);
      expect(await pageB.content(), path).not.toContain(token);
    }
    expect(
      await db`select 1 from prepkit_interview_sessions where id = ${sessionA} and user_id = ${userA}`,
    ).toHaveLength(1);
    expect(wB.errors).toEqual([]);
  } finally {
    await retireListings(db, token);
    await db.end({ timeout: 5 });
    await contextA.close();
    await contextB.close();
  }
});

// ── 5. landing answer for a signed-in member ────────────────────────────

test("@prepkit-61-p5 en signed-in member's landing answer is restored in the composer", async ({
  browser,
}, testInfo) => {
  test.setTimeout(180_000);
  const m = catalog();
  const context = await newContext(
    browser,
    testInfo.project.name,
    "landing-pro",
  );
  const provider = await stubProvider(context);
  await stubModels(context);
  try {
    await seed(context, "landing-pro");
    const page = await context.newPage();
    const w = watch(page);
    const token = `P61P5-${randomUUID().slice(0, 8)}`;
    const answer = `${token} I'd use a hash map\nthen return both indices & <O(n)>`;
    await page.goto("/en");
    await settled(page);
    const section = page.locator("#pk-landing-try");
    await section.scrollIntoViewIfNeeded();
    await section.getByLabel(m.landing.practice.try.label).first().fill(answer);
    // Prompt 62 P1-3: a member's action reads "Continue practicing".
    await section
      .getByRole("button", { name: m.landing.practice.try.submitMember })
      .first()
      .click();
    await page.waitForURL("**/member/interviews?mode=technical&draft=1");
    await practiceMounted(page);
    const composer = page.locator("#practice-first-message");
    await expect(composer).toBeVisible();
    await expect(composer).toHaveValue(new RegExp(escapeRegExp(answer)));
    await expect(page.locator("[data-practice-handoff-status]")).toHaveText(
      m.practice.handoff.kept,
    );
    await expect(page.locator("[data-landing-draft]")).toHaveCount(0);
    // The handoff is cleared once this tab saved the restored text.
    await expect
      .poll(() =>
        page.evaluate(() =>
          localStorage.getItem("prepkit.anon.v1.interviewDraft"),
        ),
      )
      .toBeNull();
    // The answer never travels in a URL or a request body.
    const encoded = encodeURIComponent(token);
    for (const url of w.urls)
      expect(url.includes(token) || url.includes(encoded), url).toBe(false);
    for (const body of w.bodies)
      expect(body.includes(token), "request body carries the answer").toBe(
        false,
      );
    expect(provider.calls).toEqual([]);
    expect(w.errors).toEqual([]);
  } finally {
    await context.close();
  }
});
