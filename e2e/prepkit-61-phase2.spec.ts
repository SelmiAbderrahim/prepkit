import { randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { knownMagicLinkToken } from "./magic-link";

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
import { allowConsoleError, expect, test } from "./support/test";

import {
  isCancelledFetchPageError,
  isCancelledPrefetchConsole,
  isCancelledRequest,
  isUnloadNoise,
  trackUnload,
} from "./support/diagnostics";

/**
 * Prompt 61, Phase 2 browser gates (P2.12) on the fixture corpus
 * (`p32-directory-*`: eight approved `arrays`/easy questions, each linked to
 * the approved `p32-directory-company`).
 *
 * - Choose question -> Interview settings -> Connect key -> Start -> recorded
 *   OpenRouter turns -> Finish -> evidence-backed report with `not assessed`.
 * - In-app Back/Next, refresh, browser back/forward and auth return keep the
 *   setup; the key is cleared on refresh by design and never reaches PrepKit,
 *   storage, cookies or a URL.
 * - Failed provider requests cost nothing; a save retry reuses its request id.
 * - Every disabled primary action names its reason (aria-describedby).
 * - `/questions` filters, Save, Random (and the exhausted pool), noindex.
 * - `/member/interviews/history`: ownership, keyset paging, idempotent
 *   delete, and rubric trends with gaps.
 * - The model combobox keyboard contract and remembered/retired models.
 *
 * The browser's `interview.models` read is served from a fixed list of ids
 * that the live public OpenRouter catalog also lists, because session
 * creation re-checks the id on the server against that public catalog (no
 * key, no charge). Every browser call to openrouter.ai is answered by a
 * recorded-shape stub; nothing reaches the provider. Keys are synthetic
 * `sk-or-v1-` + random hex. Accounts are `@example.test`.
 */

type Locale = "en" | "ar";
type Catalog = Record<string, any>;

const seedSecret = process.env.E2E_SEED_SECRET;
const databaseUrl = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];
const PROVIDER_URL = "https://openrouter.ai/api/v1/chat/completions";
const KEY_TEST_PROMPT = "Reply with the single word OK.";
const QUESTION_TITLE = (n: number) => `P32 synthetic question ${n}`;
const QUESTION_SLUG = (n: number) => `p32-directory-question-${n}`;
const COMPANY_SLUG = "p32-directory-company";
const COMPANY_NAME = "P32 Synthetic Company";
const MODEL_DEFAULT = "openai/gpt-6-luna";
const MODEL_SONNET = "anthropic/claude-sonnet-5.5";
const MODEL_SOL = "openai/gpt-6.1-sol";
// Ids present in the live public catalog on 2026-10-03; recommended flags
// and ranks follow `RECOMMENDED_INTERVIEW_MODELS`, except gpt-6.1-sol, which
// is listed under its vendor here so both listbox groups are exercised.
const MOCK_MODELS = {
  models: [
    {
      id: MODEL_DEFAULT,
      label: "OpenAI: GPT-6 Luna",
      inputPricePer1k: "0.0001",
      outputPricePer1k: "0.0005",
      contextLength: 400000,
      outputLimit: "max_tokens",
      recommended: true,
      rank: 1,
    },
    {
      id: MODEL_SONNET,
      label: "Anthropic: Claude Sonnet 5.5",
      inputPricePer1k: "0.002",
      outputPricePer1k: "0.01",
      contextLength: 1000000,
      outputLimit: "max_tokens",
      recommended: true,
      rank: 5,
    },
    {
      id: MODEL_SOL,
      label: "OpenAI: GPT-6.1 Sol",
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

const LABEL_DEFAULT = "OpenAI: GPT-6 Luna";
const LABEL_SOL = "OpenAI: GPT-6.1 Sol";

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
  const address = `192.0.2.${10 + (hash % 240)}`;
  return { "x-real-ip": address, "x-forwarded-for": address };
}

function syntheticKey() {
  return `sk-or-v1-${randomBytes(32).toString("hex")}`;
}

function escapeRegExp(text: string) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function sql() {
  expect(databaseUrl, "TEST_DATABASE_URL or DATABASE_URL").toBeTruthy();
  return postgres(databaseUrl as string, { max: 1, prepare: false });
}

// ── diagnostics ─────────────────────────────────────────────────────────────

type Watch = {
  errors: string[];
  /** A negative response this case causes on purpose. */
  expectNegative: (pattern: RegExp, status: number) => void;
  /** A request this case aborts on purpose. */
  expectFailed: (pattern: RegExp) => void;
};

function watch(page: Page): Watch {
  const errors: string[] = [];
  const negatives: { pattern: RegExp; status: number; seen: number }[] = [];
  const failed: { pattern: RegExp; seen: number }[] = [];
  trackUnload(page);
  // Prompt 70 V.4: this spec accounts for its own expected resource
  // errors below; the shared fixture defers to it for these only.
  allowConsoleError(
    page,
    /Failed to load resource: (the server responded with a status of \d{3}|net::ERR_)/,
  );
  page.on("console", (message) => {
    if (message.type() !== "error") return;
    const text = message.text();
    if (isCancelledPrefetchConsole(text)) return;
    if (isUnloadNoise(page, text)) return;
    // The browser logs each expected negative response or abort itself.
    const status = Number(text.match(/status of (\d{3})/)?.[1]);
    if (
      status &&
      negatives.some((item) => item.status === status && item.seen > 0)
    )
      return;
    if (
      /Failed to load resource: net::ERR_/.test(text) &&
      failed.some((item) => item.seen > 0)
    )
      return;
    errors.push(`console: ${text}`);
  });
  page.on("pageerror", (error) => {
    if (isCancelledFetchPageError(error.message)) return;
    if (isUnloadNoise(page, error.message)) return;
    errors.push(`page: ${error.message}`);
  });
  page.on("requestfailed", (request) => {
    const failure = request.failure()?.errorText ?? "failed";
    const match = failed.find((item) => item.pattern.test(request.url()));
    if (match) {
      match.seen += 1;
      return;
    }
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
    expectFailed: (pattern) => failed.push({ pattern, seen: 0 }),
  };
}

/**
 * Every request of the context, with its URL, body and headers, so a case can
 * prove the provider key went to openrouter.ai only, in the Authorization
 * header, and nowhere else.
 */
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

function assertKeyOnlyToProvider(traffic: Traffic[], keys: string[]) {
  const secrets = keys.flatMap((key) => [key, key.slice("sk-or-v1-".length)]);
  for (const item of traffic) {
    const host = new URL(item.url).host;
    const text = `${item.url}\n${item.body}\n${JSON.stringify(item.headers)}`;
    const leaked = secrets.filter(
      (secret) =>
        text.includes(secret) || text.includes(encodeURIComponent(secret)),
    );
    if (host === "openrouter.ai") {
      // A CORS preflight carries no credential.
      if (item.method === "OPTIONS") {
        expect(leaked).toEqual([]);
        continue;
      }
      expect(item.url, "provider path is pinned").toBe(PROVIDER_URL);
      // Only in the Authorization header, never in the body or URL.
      expect(
        secrets.some(
          (secret) => item.body.includes(secret) || item.url.includes(secret),
        ),
        "key in a provider body or URL",
      ).toBe(false);
      expect(item.headers.authorization ?? "").toMatch(/^Bearer sk-or-v1-/);
      expect(item.headers.cookie, "no cookies to the provider").toBeUndefined();
      expect(
        item.headers.referer,
        "no referrer to the provider",
      ).toBeUndefined();
      continue;
    }
    expect(leaked, `key sent to ${item.url}`).toEqual([]);
  }
}

async function assertKeyNotStored(
  page: Page,
  context: BrowserContext,
  keys: string[],
) {
  const state = await page.evaluate(() => ({
    local: Object.entries(localStorage),
    session: Object.entries(sessionStorage),
    cookie: document.cookie,
    href: location.href,
    history: history.length,
  }));
  const cookies = await context.cookies();
  const text = JSON.stringify({ state, cookies });
  for (const key of keys) {
    expect(text.includes(key), "key in storage, cookies or URL").toBe(false);
    expect(text.includes(key.slice("sk-or-v1-".length))).toBe(false);
  }
}

// ── provider and catalog stubs ──────────────────────────────────────────────

type ProviderStub = {
  calls: { kind: "test" | "turn" | "report"; authorization: string }[];
  /** Keys that the stub rejects with 401 (key test and turns). */
  invalidKeys: Set<string>;
  /** Next turn failure: an HTTP 500, or an aborted (timed-out) request. */
  failNext: Array<"500" | "timeout">;
  turnReplies: string[];
  /** Builds the report JSON from the transcript the browser sent. */
  report: (transcript: TranscriptTurn[]) => unknown;
};
type TranscriptTurn = { id: string; role: string; content: string };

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

async function stubProvider(context: BrowserContext): Promise<ProviderStub> {
  const stub: ProviderStub = {
    calls: [],
    invalidKeys: new Set(),
    failNext: [],
    turnReplies: [],
    report: () => notAssessedReport(),
  };
  await context.route(/^https:\/\/openrouter\.ai\//, async (route) => {
    const request = route.request();
    const authorization = request.headers().authorization ?? "";
    const key = authorization.replace(/^Bearer /, "");
    const body = (request.postDataJSON() ?? {}) as {
      stream?: boolean;
      messages?: { role: string; content: unknown }[];
      max_tokens?: number;
    };
    const texts = (body.messages ?? []).map((m) => messageText(m.content));
    const kind: "test" | "turn" | "report" = body.stream
      ? "turn"
      : texts.some((text) => text === KEY_TEST_PROMPT) && body.max_tokens === 1
        ? "test"
        : "report";
    stub.calls.push({ kind, authorization });
    if (request.url() !== PROVIDER_URL)
      return route.fulfill({ status: 404, body: "unexpected path" });
    if (stub.invalidKeys.has(key))
      return route.fulfill({
        status: 401,
        contentType: "application/json",
        body: JSON.stringify({
          error: { code: 401, message: "No auth credentials found" },
        }),
      });
    if (kind === "test")
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: completion("OK"),
      });
    if (kind === "turn") {
      const failure = stub.failNext.shift();
      if (failure === "500")
        return route.fulfill({
          status: 500,
          contentType: "application/json",
          body: JSON.stringify({ error: { code: 500, message: "synthetic" } }),
        });
      if (failure === "timeout") return route.abort("timedout");
      return route.fulfill({
        status: 200,
        contentType: "text/event-stream",
        body: sse(stub.turnReplies.shift() ?? "What would you test next?"),
      });
    }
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

function notAssessed() {
  return { status: "not_assessed", score: null, evidence: [], tips: [] };
}
function notAssessedReport() {
  return {
    correctness: notAssessed(),
    communication: notAssessed(),
    tradeoffs: notAssessed(),
    ai_fluency: notAssessed(),
    notAssessed: ["correctness", "communication", "tradeoffs", "ai_fluency"],
  };
}

/**
 * Serve `interview.models` from MOCK_MODELS inside any tRPC batch, passing the
 * other procedures of the batch to the server. `hold` delays the answer and
 * `fail` answers with a tRPC error, for the loading and error states.
 */
type ModelsControl = {
  hold: Promise<void> | null;
  fail: boolean;
  requests: number;
};
async function stubModels(context: BrowserContext): Promise<ModelsControl> {
  const control: ModelsControl = { hold: null, fail: false, requests: 0 };
  await context.route(/\/api\/trpc\/[^?]*interview\.models/, async (route) => {
    control.requests += 1;
    if (control.hold) await control.hold;
    await serveModels(route, control.fail).catch(() => undefined);
  });
  return control;
}

async function serveModels(route: Route, fail: boolean) {
  const url = new URL(route.request().url());
  const paths = url.pathname.replace(/^\/api\/trpc\//, "").split(",");
  const models = fail
    ? {
        error: {
          message: "catalog unavailable",
          code: -32603,
          data: { code: "INTERNAL_SERVER_ERROR", httpStatus: 500 },
        },
      }
    : { result: { data: MOCK_MODELS } };
  if (!url.searchParams.has("batch"))
    return route.fulfill({ status: fail ? 500 : 200, json: models });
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
    // A batch with one failed member is answered 207 by tRPC.
    status: fail ? (paths.length > 1 ? 207 : 500) : 200,
    json: paths.map((path) =>
      path === "interview.models" ? models : restBodies[cursor++],
    ),
  });
}

// ── accounts and fixtures ───────────────────────────────────────────────────

async function seed(context: BrowserContext, email: string): Promise<string> {
  expect(seedSecret, "E2E_SEED_SECRET is required").toBeTruthy();
  const response = await context.request.post("/api/test/seed-session", {
    headers: { "x-e2e-seed-secret": seedSecret as string },
    data: { email },
  });
  expect(response.ok()).toBe(true);
  const body = (await response.json()) as { user: { id: string } };
  return body.user.id;
}

async function newContext(
  browser: Browser,
  project: string,
  locale: Locale,
  label: string,
  options: Record<string, unknown> = {},
) {
  const context = await browser.newContext({
    ...projectDevice(project),
    locale: locale === "ar" ? "ar-SA" : "en-US",
    reducedMotion: "reduce",
    extraHTTPHeaders: clientHeaders(`p61-p2-${project}-${locale}-${label}`),
    ...options,
  });
  // Bounded waits, so a stalled navigation fails at its own line.
  context.setDefaultNavigationTimeout(60_000);
  context.setDefaultTimeout(60_000);
  return context;
}

function email(label: string, project: string, locale: string) {
  return `p61-p2-${label}-${project}-${locale}-${randomUUID().slice(0, 8)}@example.test`;
}

async function questionIds(db: postgres.Sql) {
  const rows = await db<{ id: string; slug: string }[]>`
    select id, slug from prepkit_questions
     where slug like 'p32-directory-question-%' and status = 'approved'
     order by slug`;
  expect(rows.length, "fixture questions").toBe(8);
  return Object.fromEntries(rows.map((row) => [row.slug, row.id]));
}

/**
 * A completed session with one member turn and an accepted report. A `null`
 * score is written as not assessed; an assessed score quotes the member turn.
 */
async function seedReportedSession(
  db: postgres.Sql,
  userId: string,
  options: {
    startedAt: string;
    mode?: string;
    questionId?: string | null;
    scores?: Record<string, number | null> | null;
    marker?: string;
  },
) {
  const sessionId = randomUUID();
  const attemptId = randomUUID();
  const turnId = randomUUID();
  const answer = `${options.marker ?? "seeded"} I would sort first and then use two pointers.`;
  await db`insert into prepkit_interview_sessions
    (id,user_id,request_id,request_hash,mode,persona,language,company_id,provider,model,status,started_at,ended_at,question_id)
    values (${sessionId},${userId},${randomUUID()},'p61-p2-seed',${options.mode ?? "technical"},'neutral','en',null,'openrouter',${MODEL_DEFAULT},'completed',${options.startedAt},${options.startedAt},${options.questionId ?? null})`;
  await db`insert into prepkit_interview_attempts
    (id,session_id,request_id,content,status,created_at,expires_at,accepted_at)
    values (${attemptId},${sessionId},${randomUUID()},${answer},'accepted',${options.startedAt},${new Date(new Date(options.startedAt).getTime() + 300_000).toISOString()},${options.startedAt})`;
  await db`insert into prepkit_interview_turns
    (id,session_id,attempt_id,sequence,role,content,asked_question_fingerprint,created_at)
    values
    (${turnId},${sessionId},${attemptId},0,'user',${answer},null,${options.startedAt}),
    (${randomUUID()},${sessionId},${attemptId},1,'assistant','What is the complexity?',${randomBytes(32).toString("hex")},${options.startedAt})`;
  if (options.scores) {
    const criteria = [
      "correctness",
      "communication",
      "tradeoffs",
      "ai_fluency",
    ];
    const report: Record<string, unknown> = {};
    for (const criterion of criteria) {
      const score = options.scores[criterion] ?? null;
      report[criterion] =
        score === null
          ? notAssessed()
          : {
              status: "assessed",
              score,
              evidence: [{ turnId, excerpt: "use two pointers" }],
              tips: ["State the invariant before coding."],
            };
    }
    report.notAssessed = criteria.filter(
      (criterion) => (options.scores?.[criterion] ?? null) === null,
    );
    await db`insert into prepkit_interview_reports (session_id, report, created_at)
      values (${sessionId}, ${db.json(report as never)}, ${options.startedAt})`;
  }
  return sessionId;
}

async function acceptedCount(db: postgres.Sql, userId: string) {
  const [row] = await db<{ accepted: number }[]>`
    select count(*)::int as accepted
      from prepkit_interview_attempts a
      join prepkit_interview_sessions s on s.id = a.session_id
     where s.user_id = ${userId} and a.status = 'accepted'`;
  return row?.accepted ?? 0;
}

// ── page helpers ────────────────────────────────────────────────────────────

async function practiceMounted(page: Page) {
  await page.locator("[data-practice]").first().waitFor({ timeout: 60_000 });
}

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

/** A disabled primary action whose accessible description is its reason.
 * The reason can change while state settles (catalog loading -> key), so the
 * described text is polled. */
async function expectBlocked(button: Locator, reason: string) {
  await expect(button).toBeDisabled();
  const page = button.page();
  await expect
    .poll(
      async () => {
        const ids = ((await button.getAttribute("aria-describedby")) ?? "")
          .split(/\s+/)
          .filter(Boolean);
        const texts: string[] = [];
        for (const id of ids)
          texts.push(
            ((await page.locator(`[id="${id}"]`).textContent()) ?? "").trim(),
          );
        return texts.join(" ");
      },
      {
        message: "aria-describedby text on a disabled action",
        timeout: 30_000,
      },
    )
    .toContain(reason);
  await expect(button).toBeDisabled();
  await expect(button).toHaveAccessibleDescription(
    new RegExp(escapeRegExp(reason)),
  );
}

function step(
  page: Page,
  name: "question" | "settings" | "connect" | "review",
) {
  return page.locator(`[data-practice-step="${name}"]`);
}

function primary(page: Page, m: Catalog, name: "question" | "settings") {
  return page.getByRole("button", { name: m.practice.setupFlow.next[name] });
}

/** The question source radios sit in a disclosure that starts closed when
 * the interviewer asks; open it first when needed. */
async function chooseSource(
  page: Page,
  m: Catalog,
  value: "catalog" | "interviewer" | "landing",
) {
  const radio = page.getByRole("radio", {
    name: m.practice.setupFlow.source[value],
  });
  if (!(await radio.isVisible()))
    await step(page, "question")
      .locator("summary")
      .filter({ hasText: m.practice.setupFlow.source.legend })
      .click();
  await radio.check();
}

async function chooseCatalogQuestion(page: Page, m: Catalog, n: number) {
  await chooseSource(page, m, "catalog");
  const option = page.getByRole("radio", {
    name: new RegExp(`${escapeRegExp(QUESTION_TITLE(n))}\\b`),
  });
  await expect(option).toBeVisible({ timeout: 30_000 });
  await option.check();
  // Prompt 62 P1-16: the choice is shown once, as the checked radio.
  await expect(option).toBeChecked();
}

async function toSettings(page: Page, m: Catalog) {
  await primary(page, m, "question").click();
  await expect(step(page, "settings")).toBeVisible();
  // Each step heading receives focus when the member moves to it.
  await expect(step(page, "settings").locator("h3").first()).toBeFocused();
}

async function toConnect(page: Page, m: Catalog) {
  const next = primary(page, m, "settings");
  await expect(next).toBeEnabled({ timeout: 30_000 });
  await next.click();
  await expect(step(page, "connect")).toBeVisible();
  await expect(page.locator("#practice-secret")).toBeVisible();
}

/** The Connect step's primary action: blocked by key/model reasons. */
function reviewButton(page: Page, m: Catalog) {
  return page.getByRole("button", { name: m.practice.wizard.nextReview });
}

async function toReview(page: Page, m: Catalog) {
  const next = reviewButton(page, m);
  await expect(next).toBeEnabled({ timeout: 30_000 });
  await next.click();
  await expect(step(page, "review")).toBeVisible();
}

function startButton(page: Page, m: Catalog) {
  return page.getByRole("button", { name: m.practice.start });
}

/** Mode and interviewer style are radio cards on the question step. */
function choice(page: Page, name: string) {
  return step(page, "question").getByRole("radio", {
    name,
    exact: true,
  });
}

async function chooseCompany(page: Page, m: Catalog, name: string) {
  const input = step(page, "settings").getByRole("combobox", {
    name: m.practice.company,
  });
  await input.click();
  await page.getByRole("option", { name }).click();
  await expect(input).toHaveValue(name);
}

/** A control wrapped in its <label>; the label text identifies it. */
function field(scope: Page | Locator, label: string) {
  // Prompt 62 SF.4: the shared PkSelect sits beside its <label for>, not
  // inside it, so find the control by its accessible name.
  return scope.getByLabel(label, { exact: true }).first();
}

function combobox(page: Page) {
  return page.locator("[data-practice-model-combobox] [role=combobox]");
}

// ── 1. choose -> settings -> connect -> start -> turns -> report ───────────

for (const locale of ["en", "ar"] as const) {
  test(`@prepkit-61-p2 ${locale} catalog question -> settings -> key test (401, success) -> start -> recorded turns -> evidence-backed report`, async ({
    browser,
  }, testInfo) => {
    test.setTimeout(300_000);
    const m = catalog(locale);
    const db = sql();
    const context = await newContext(
      browser,
      testInfo.project.name,
      locale,
      "flow",
    );
    const traffic = recordTraffic(context);
    const provider = await stubProvider(context);
    await stubModels(context);
    const key = syntheticKey();
    const badKey = syntheticKey();
    provider.invalidKeys.add(badKey);
    try {
      const userId = await seed(
        context,
        email("flow", testInfo.project.name, locale),
      );
      const ids = await questionIds(db);
      const page = await context.newPage();
      const w = watch(page);
      w.expectNegative(/openrouter\.ai/, 401);
      await page.goto(`/${locale}/member/interviews`);
      await practiceMounted(page);
      await expect(page.locator("html")).toHaveAttribute(
        "dir",
        locale === "ar" ? "rtl" : "ltr",
      );

      // Step 1: the catalog source without a pick explains the block.
      await expect(step(page, "question")).toBeVisible();
      await expect(page.locator("#practice-secret")).toBeHidden();
      await chooseSource(page, m, "catalog");
      await expectBlocked(
        primary(page, m, "question"),
        m.practice.setupFlow.blocked.question,
      );
      await chooseCatalogQuestion(page, m, 3);
      await expect(primary(page, m, "question")).toBeEnabled();
      await page.waitForLoadState("networkidle");
      await axe(page, `${locale} practice step 1 (catalog picker)`);

      // Step 2: interview settings.
      await toSettings(page, m);
      await axe(page, `${locale} practice step 2 (settings)`);

      // Step 3: provider, model (default = top recommendation), key,
      // show/hide, Test key.
      await toConnect(page, m);
      await expect(combobox(page)).toHaveValue(LABEL_DEFAULT, {
        timeout: 30_000,
      });
      await combobox(page).click();
      await expect(page.getByRole("listbox")).toBeVisible();
      await axe(page, `${locale} practice step 3 (model list open)`);
      await page.keyboard.press("Escape");
      const start = reviewButton(page, m);
      await expectBlocked(start, m.practice.setupFlow.blocked.key);
      await expect(
        page.locator("[data-practice-provider-current=openrouter]"),
      ).toBeVisible();
      // Prompt 62 P1-11: OpenRouter only, plus a "coming soon" line whose
      // SF.3 tooltip names the unavailable providers.
      await expect(
        page.locator("[data-practice-provider-unavailable]"),
      ).toHaveCount(0);
      const more = page.locator("[data-practice-provider-more]");
      await expect(more).toHaveText(m.practice.providerPicker.comingSoonMore);
      await more.focus();
      await expect(page.getByRole("tooltip")).toContainText("OpenAI");
      await expect(
        page.getByRole("link", {
          name: new RegExp(escapeRegExp(m.practice.keyConnect.getKey)),
        }),
      ).toHaveAttribute("href", "https://openrouter.ai/keys");

      const field = page.locator("#practice-secret");
      const toggle = page.locator("[data-practice-key-visibility]");
      await field.fill(badKey);
      await expect(field).toHaveAttribute("type", "password");
      await expect(toggle).toHaveAttribute("aria-pressed", "false");
      await toggle.click();
      await expect(field).toHaveAttribute("type", "text");
      await expect(toggle).toHaveAttribute("aria-pressed", "true");
      await expect(toggle).toBeFocused();
      await axe(page, `${locale} practice step 3 (key shown, disclosure open)`);
      await toggle.click();
      await expect(field).toHaveAttribute("type", "password");

      // Test key with a rejected key: a closed message and Start blocked.
      await page.getByRole("button", { name: m.practice.key.test }).click();
      const outcome = page.locator("[data-practice-key-outcome]");
      await expect(outcome).toHaveAttribute(
        "data-practice-key-outcome",
        "invalidKey",
      );
      await expect(outcome).toHaveText(m.practice.key.outcomes.invalidKey);
      await expectBlocked(start, m.practice.setupFlow.blocked.keyFailed);

      // A working key: success, Start enabled. The test spends no message.
      await field.fill(key);
      await expect(outcome).toHaveText("");
      await page.getByRole("button", { name: m.practice.key.test }).click();
      await expect(outcome).toHaveText(m.practice.key.outcomes.success);
      await expect(start).toBeEnabled();
      expect(provider.calls.map((call) => call.kind)).toEqual(["test", "test"]);
      expect(await acceptedCount(db, userId)).toBe(0);
      await assertKeyNotStored(page, context, [key, badKey]);

      // Step 4: review with the visible cost estimate, then Start. The
      // server re-checks the model against the public catalog.
      await toReview(page, m);
      await expect(page.locator("[data-practice-summary]")).toContainText(
        QUESTION_TITLE(3),
      );
      await expect(page.locator("[data-practice-cost]")).toBeVisible();
      await expect(page.locator("[data-practice-cost-total]")).not.toHaveText(
        m.practice.cost.unknown,
      );
      await axe(page, `${locale} practice step 4 (review)`);
      await startButton(page, m).click();
      await page.waitForURL(/[?&]session=[0-9a-f-]{36}/, { timeout: 60_000 });
      const sessionId = new URL(page.url()).searchParams.get("session") ?? "";
      const [created] = await db<
        { question_id: string | null; model: string; mode: string }[]
      >`select question_id, model, mode from prepkit_interview_sessions
          where id = ${sessionId} and user_id = ${userId}`;
      expect(created).toMatchObject({
        question_id: ids[QUESTION_SLUG(3)],
        model: MODEL_DEFAULT,
        mode: "technical",
      });
      const answerBox = page.locator("#practice-answer");
      await expect(answerBox).toHaveValue(
        new RegExp(escapeRegExp(QUESTION_TITLE(3))),
      );

      // Turn 1 (the opening request) and turn 2 (the member's answer).
      const reply1 =
        locale === "ar"
          ? "صف الحل بخطوات واضحة."
          : "Walk me through your approach.";
      const reply2 =
        locale === "ar"
          ? "ما تعقيد الذاكرة؟"
          : "What is the memory complexity?";
      provider.turnReplies.push(reply1, reply2);
      // The accepted-message projection (the session UI has no turn meter).
      await expect.poll(() => acceptedCount(db, userId)).toBe(0);
      await page.getByRole("button", { name: m.practice.send }).click();
      await expect(page.getByRole("log")).toContainText(reply1);
      // The accepted-message projection (the session UI has no turn meter).
      await expect.poll(() => acceptedCount(db, userId)).toBe(1);

      const token = `P61P2-${randomUUID().slice(0, 8)}`;
      const evidence1 = `${token} I sort the array and move two pointers inward`;
      const evidence2 = "I explain each step before I write code";
      const memberAnswer = `${evidence1}. ${evidence2}, then I check duplicates.`;
      await answerBox.fill(memberAnswer);
      await page.getByRole("button", { name: m.practice.send }).click();
      await expect(page.getByRole("log")).toContainText(reply2);
      // The accepted-message projection (the session UI has no turn meter).
      await expect.poll(() => acceptedCount(db, userId)).toBe(2);
      expect(await acceptedCount(db, userId)).toBe(2);

      // The recorded report quotes the member turn for two criteria, forges
      // an assistant quote for a third, and leaves the fourth unassessed.
      provider.report = (transcript) => {
        const member = transcript.find(
          (turn) => turn.role === "user" && turn.content.includes(token),
        );
        const assistant = transcript.find((turn) => turn.role === "assistant");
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
          tradeoffs: {
            status: "assessed",
            score: 4,
            evidence: [{ turnId: assistant?.id, excerpt: assistant?.content }],
            tips: ["Forged from assistant text."],
          },
          ai_fluency: notAssessed(),
          notAssessed: ["ai_fluency"],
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
      const quotes = page.locator("section blockquote");
      await expect(quotes).toHaveCount(2);
      expect(await quotes.allTextContents()).toEqual([evidence1, evidence2]);

      // Stored report: evidence quotes a member turn of this session exactly.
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
        expect(turn?.content).toContain(item.evidence[0].excerpt);
        expect(turn?.content).toBe(memberAnswer);
      }
      expect(stored?.report.tradeoffs.status).toBe("not_assessed");
      expect(stored?.report.ai_fluency).toMatchObject({
        status: "not_assessed",
        score: null,
      });
      expect([...(stored?.report.notAssessed ?? [])].sort()).toEqual([
        "ai_fluency",
        "tradeoffs",
      ]);
      await page.waitForLoadState("networkidle");
      await axe(page, `${locale} practice report`);

      // Key boundaries.
      expect(provider.calls.map((call) => call.kind)).toEqual([
        "test",
        "test",
        "turn",
        "turn",
        "report",
      ]);
      expect(
        provider.calls
          .slice(1)
          .every((c) => c.authorization === `Bearer ${key}`),
      ).toBe(true);
      await assertKeyNotStored(page, context, [key, badKey]);
      assertKeyOnlyToProvider(traffic, [key, badKey]);
      const [leak] = await db<{ n: number }[]>`
        select (select count(*) from prepkit_interview_turns where content like ${`%${key.slice(9)}%`})
             + (select count(*) from prepkit_interview_attempts where content like ${`%${key.slice(9)}%`})
             + (select count(*) from prepkit_interview_reports where report::text like ${`%${key.slice(9)}%`})
             + (select count(*) from prepkit_interview_sessions where request_hash like ${`%${key.slice(9)}%`} or model like ${`%${key.slice(9)}%`}) as n`;
      expect(Number(leak?.n)).toBe(0);
      expect(w.errors).toEqual([]);
    } finally {
      await db.end({ timeout: 5 });
      await context.close();
    }
  });

  test(`@prepkit-61-p2 ${locale} "Practice this" from /questions preselects the question and the session records it`, async ({
    browser,
  }, testInfo) => {
    test.setTimeout(240_000);
    const m = catalog(locale);
    const db = sql();
    const context = await newContext(
      browser,
      testInfo.project.name,
      locale,
      "practice-this",
    );
    const traffic = recordTraffic(context);
    const provider = await stubProvider(context);
    await stubModels(context);
    const key = syntheticKey();
    try {
      const userId = await seed(
        context,
        email("practice-this", testInfo.project.name, locale),
      );
      const ids = await questionIds(db);
      const page = await context.newPage();
      const w = watch(page);
      await page.goto(`/${locale}/questions`);
      await page.waitForLoadState("networkidle");
      const link = page.locator(
        `main a[href="/${locale}/member/interviews?mode=technical&question=${QUESTION_SLUG(2)}"]`,
      );
      await expect(link).toHaveCount(1);
      await expect(link).toHaveAccessibleName(
        new RegExp(escapeRegExp(m.questions.card.practice)),
      );
      await link.click();
      await page.waitForURL(
        `**/member/interviews?mode=technical&question=${QUESTION_SLUG(2)}`,
      );
      await practiceMounted(page);
      await expect(
        page.getByRole("radio", { name: m.practice.setupFlow.source.catalog }),
      ).toBeChecked();
      // P1-5: the picker opens on the page holding the preselected question.
      await expect(
        page.getByRole("radio", {
          name: new RegExp(`${escapeRegExp(QUESTION_TITLE(2))}\\b`),
        }),
      ).toBeChecked();
      await expect(primary(page, m, "question")).toBeEnabled();
      await toSettings(page, m);
      await toConnect(page, m);
      await page.locator("#practice-secret").fill(key);
      await toReview(page, m);
      await startButton(page, m).click();
      await page.waitForURL(/[?&]session=[0-9a-f-]{36}/, { timeout: 60_000 });
      const sessionId = new URL(page.url()).searchParams.get("session") ?? "";
      const [created] = await db<{ question_id: string | null }[]>`
        select question_id from prepkit_interview_sessions
         where id = ${sessionId} and user_id = ${userId}`;
      expect(created?.question_id).toBe(ids[QUESTION_SLUG(2)]);
      // An unknown slug falls back to the picker without naming it.
      const bogus = `p32-directory-question-zz${randomUUID().slice(0, 4)}`;
      await page.goto(`/${locale}/member/interviews?question=${bogus}`);
      await practiceMounted(page);
      await expect(
        page.getByText(m.practice.questionNotice.unavailable),
      ).toBeVisible();
      await expect(page.locator("main")).not.toContainText(bogus);
      expect(provider.calls).toEqual([]);
      assertKeyOnlyToProvider(traffic, [key]);
      await assertKeyNotStored(page, context, [key]);
      expect(w.errors).toEqual([]);
    } finally {
      await db.end({ timeout: 5 });
      await context.close();
    }
  });
}

// ── 2. back / next / refresh / browser history / auth return ────────────────

for (const locale of ["en", "ar"] as const) {
  test(`@prepkit-61-p2 ${locale} Back/Next, refresh and browser back/forward keep question, mode, settings and model; the key is cleared on refresh`, async ({
    browser,
  }, testInfo) => {
    test.setTimeout(240_000);
    const m = catalog(locale);
    const context = await newContext(
      browser,
      testInfo.project.name,
      locale,
      "preserve",
    );
    const traffic = recordTraffic(context);
    const provider = await stubProvider(context);
    await stubModels(context);
    const key = syntheticKey();
    try {
      await seed(context, email("preserve", testInfo.project.name, locale));
      const page = await context.newPage();
      const w = watch(page);
      await page.goto(`/${locale}/questions?mode=technical`);
      await page.waitForLoadState("networkidle");
      await page
        .locator(
          `main a[href="/${locale}/member/interviews?mode=technical&question=${QUESTION_SLUG(1)}"]`,
        )
        .click();
      await page.waitForURL("**/member/interviews?**");
      await practiceMounted(page);
      // The radio is visually hidden inside its card; click the card.
      await step(page, "question")
        .locator("label")
        .filter({
          has: page.getByRole("radio", {
            name: m.interview.personas.challenging,
            exact: true,
          }),
        })
        .click();
      await expect(
        choice(page, m.interview.personas.challenging),
      ).toBeChecked();
      await toSettings(page, m);
      const settings = step(page, "settings");
      await field(settings, m.practice.language).selectOption("fr");
      await chooseCompany(page, m, COMPANY_NAME);
      await settings.locator("#practice-role").fill("Platform engineer");
      await toConnect(page, m);
      await combobox(page).click();
      await page
        .getByRole("option", { name: new RegExp(escapeRegExp(MODEL_SOL)) })
        .click();
      await expect(combobox(page)).toHaveValue(LABEL_SOL);
      await page.locator("#practice-secret").fill(key);

      const expectSettings = async () => {
        await expect(step(page, "settings")).toBeVisible();
        await expect(field(settings, m.practice.language)).toHaveValue("fr");
        await expect(
          settings.getByRole("combobox", { name: m.practice.company }),
        ).toHaveValue(COMPANY_NAME);
        await expect(settings.locator("#practice-role")).toHaveValue(
          "Platform engineer",
        );
      };
      const expectQuestion = async () => {
        await expect(step(page, "question")).toBeVisible();
        await expect(
          page.getByRole("radio", {
            name: new RegExp(`${escapeRegExp(QUESTION_TITLE(1))}\\b`),
          }),
        ).toBeChecked({ timeout: 30_000 });
        await expect(choice(page, m.interview.modes.technical)).toBeChecked();
        await expect(
          choice(page, m.interview.personas.challenging),
        ).toBeChecked();
      };
      const back = () =>
        page
          .getByRole("button", { name: m.practice.setupFlow.back, exact: true })
          .click();

      // In-app Back twice, then Next twice: nothing is lost, key included.
      await back();
      await expectSettings();
      await back();
      await expectQuestion();
      await primary(page, m, "question").click();
      await expectSettings();
      await toConnect(page, m);
      await expect(page.locator("#practice-secret")).toHaveValue(key);
      await expect(combobox(page)).toHaveValue(LABEL_SOL);
      // The review summary's Edit goes straight back to a step.
      await toReview(page, m);
      const summary = page.locator("[data-practice-summary]");
      await expect(summary).toContainText(QUESTION_TITLE(1));
      await expect(summary).toContainText(LABEL_SOL);
      await expect(summary).toContainText("Platform engineer");
      await assertKeyNotStored(page, context, [key]);
      await back();
      await expect(step(page, "connect")).toBeVisible();

      // Refresh: the step and choices come back; the key does not.
      await page.reload();
      await practiceMounted(page);
      await expect(step(page, "connect")).toBeVisible();
      await expect(page.locator("#practice-secret")).toHaveValue("");
      await expectBlocked(
        reviewButton(page, m),
        m.practice.setupFlow.blocked.key,
      );
      await expect(combobox(page)).toHaveValue(LABEL_SOL);
      await back();
      await expectSettings();
      await back();
      await expectQuestion();
      await primary(page, m, "question").click();
      await toConnect(page, m);
      await page.locator("#practice-secret").fill(key);

      // Browser history: setup steps are not history entries (documented:
      // not implemented). Back leaves the page; Forward returns to it with
      // the same choices, and the key is gone.
      await page.waitForLoadState("networkidle");
      await page.goBack();
      await page.waitForURL(`**/${locale}/questions?mode=technical`);
      // A history traversal is a client navigation: wait for the rendered
      // page, not just the URL, before going forward again.
      await expect(page.locator("[data-practice]")).toHaveCount(0);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(
        m.questions.heading,
      );
      await page.waitForLoadState("networkidle");
      await page.goForward();
      await page.waitForURL("**/member/interviews?**");
      await practiceMounted(page);
      await expect(step(page, "connect")).toBeVisible();
      await expect(page.locator("#practice-secret")).toHaveValue("");
      await expect(combobox(page)).toHaveValue(LABEL_SOL);
      await back();
      await expectSettings();
      await assertKeyNotStored(page, context, [key]);
      assertKeyOnlyToProvider(traffic, [key]);
      expect(provider.calls).toEqual([]);
      expect(w.errors).toEqual([]);
    } finally {
      await context.close();
    }
  });
}

test("@prepkit-61-p2 en visitor Practice this -> magic link -> question preselected at step 1", async ({
  browser,
}, testInfo) => {
  test.setTimeout(180_000);
  const m = catalog("en");
  const db = sql();
  const context = await newContext(
    browser,
    testInfo.project.name,
    "en",
    "visitor-practice",
  );
  await stubProvider(context);
  await stubModels(context);
  try {
    const page = await context.newPage();
    const w = watch(page);
    await page.goto("/en/questions");
    await page.waitForLoadState("networkidle");
    await page
      .locator(
        `main a[href="/en/member/interviews?mode=technical&question=${QUESTION_SLUG(4)}"]`,
      )
      .click();
    await page.waitForURL("**/sign-in**");
    const next = new URL(page.url()).searchParams.get("next");
    expect(next).toBe(
      `/en/member/interviews?mode=technical&question=${QUESTION_SLUG(4)}`,
    );
    const address = email("visitor", testInfo.project.name, "en");
    await page.getByLabel(m.account.signIn.emailLabel).fill(address);
    await page.getByRole("button", { name: m.account.signIn.submit }).click();
    await expect(
      page.getByRole("heading", { name: m.account.sent.title }),
    ).toBeVisible();
    const token = await knownMagicLinkToken(db, address);
    expect(token).toBeTruthy();
    await page.goto(
      `/en/sign-in/verify?token=${token}&next=${encodeURIComponent(next ?? "")}`,
      { waitUntil: "commit" },
    );
    await page.waitForURL("**/member/interviews?**");
    await practiceMounted(page);
    await expect(step(page, "question")).toBeVisible();
    await expect(
      page.getByRole("radio", {
        name: new RegExp(`${escapeRegExp(QUESTION_TITLE(4))}\\b`),
      }),
    ).toBeChecked();
    await expect(primary(page, m, "question")).toBeEnabled();
    expect(w.errors).toEqual([]);
  } finally {
    await db.end({ timeout: 5 });
    await context.close();
  }
});

// ── 3. failed provider requests cost nothing; save retry reuses its id ──────

for (const locale of ["en", "ar"] as const) {
  test(`@prepkit-61-p2 ${locale} provider 500 and timeout accept nothing; a failed save retries with the same request id and no duplicate`, async ({
    browser,
  }, testInfo) => {
    test.setTimeout(240_000);
    const m = catalog(locale);
    const db = sql();
    const context = await newContext(
      browser,
      testInfo.project.name,
      locale,
      "failures",
    );
    const traffic = recordTraffic(context);
    const provider = await stubProvider(context);
    await stubModels(context);
    const key = syntheticKey();
    try {
      const userId = await seed(
        context,
        email("failures", testInfo.project.name, locale),
      );
      const sessionId = randomUUID();
      await db`insert into prepkit_interview_sessions
        (id,user_id,request_id,request_hash,mode,persona,language,company_id,provider,model)
        values (${sessionId},${userId},${randomUUID()},'p61-p2-failures','technical','neutral',${locale},null,'openrouter','recorded/text')`;
      const page = await context.newPage();
      const w = watch(page);
      w.expectNegative(/openrouter\.ai/, 500);
      w.expectFailed(/openrouter\.ai/);
      w.expectFailed(/interview\.complete/);
      await page.goto(`/${locale}/member/interviews?session=${sessionId}`);
      await practiceMounted(page);
      await page.locator("#practice-secret").fill(key);
      const answer = page.locator("#practice-answer");
      const draft = `${randomUUID().slice(0, 6)} I would measure p95 latency first.`;
      await answer.fill(draft);
      // The accepted-message projection (the session UI has no turn meter).
      await expect.poll(() => acceptedCount(db, userId)).toBe(0);
      const alert = page.locator('section[role="alert"]');

      for (const failure of ["500", "timeout"] as const) {
        provider.failNext.push(failure);
        const send = page.getByRole("button", {
          name: failure === "500" ? m.practice.send : m.practice.regenerate,
        });
        await send.click();
        await expect(alert).toContainText(m.practice.errors.provider);
        await expect(answer).toHaveValue(draft);
        // The accepted-message projection (the session UI has no turn meter).
        await expect.poll(() => acceptedCount(db, userId)).toBe(0);
        expect(await acceptedCount(db, userId), `${failure} accepted`).toBe(0);
        const turns =
          await db`select 1 from prepkit_interview_turns where session_id = ${sessionId}`;
        expect(turns, `${failure} turns`).toHaveLength(0);
        // The alert shows before the release round trip completes.
        await expect
          .poll(
            async () =>
              (
                await db`select 1 from prepkit_interview_attempts
                  where session_id = ${sessionId} and status in ('reserved','accepted')`
              ).length,
            { message: `${failure} released` },
          )
          .toBe(0);
      }
      // UI reads the authoritative projection after a reload, too.
      await page.reload();
      await practiceMounted(page);
      // The accepted-message projection (the session UI has no turn meter).
      await expect.poll(() => acceptedCount(db, userId)).toBe(0);
      await page.locator("#practice-secret").fill(key);
      await expect(answer).toHaveValue(draft);

      // The provider answers, but the first acknowledgement is lost.
      const reply =
        locale === "ar"
          ? "ما الذي ستقيسه بعد ذلك؟"
          : "What would you measure next?";
      provider.turnReplies.push(reply);
      const completes: string[] = [];
      let dropFirst = true;
      await page.route(/\/api\/trpc\/interview\.complete/, async (route) => {
        completes.push(route.request().postData() ?? "");
        if (dropFirst) {
          dropFirst = false;
          await route.abort("failed");
          return;
        }
        await route.continue();
      });
      await page.getByRole("button", { name: m.practice.send }).click();
      const retry = page.getByRole("button", { name: m.practice.retrySave });
      await expect(retry).toBeVisible({ timeout: 30_000 });
      expect(await acceptedCount(db, userId)).toBe(0);
      const providerTurns = provider.calls.filter(
        (c) => c.kind === "turn",
      ).length;
      await retry.click();
      await expect(page.getByRole("log")).toContainText(reply);
      // The accepted-message projection (the session UI has no turn meter).
      await expect.poll(() => acceptedCount(db, userId)).toBe(1);
      expect(completes).toHaveLength(2);
      const ids = completes.map(
        (body) => body.match(/"requestId":"([0-9a-f-]{36})"/)?.[1],
      );
      expect(ids[0]).toBeTruthy();
      expect(ids[1]).toBe(ids[0]);
      // The retry re-sent only the acknowledgement, not a provider call.
      expect(provider.calls.filter((c) => c.kind === "turn").length).toBe(
        providerTurns,
      );
      expect(await acceptedCount(db, userId)).toBe(1);
      const accepted = await db`select 1 from prepkit_interview_attempts
        where session_id = ${sessionId} and status = 'accepted'`;
      expect(accepted).toHaveLength(1);
      const turns = await db<{ role: string }[]>`
        select role from prepkit_interview_turns where session_id = ${sessionId} order by sequence`;
      expect(turns.map((t) => t.role)).toEqual(["user", "assistant"]);
      assertKeyOnlyToProvider(traffic, [key]);
      await assertKeyNotStored(page, context, [key]);
      expect(w.errors).toEqual([]);
    } finally {
      await db.end({ timeout: 5 });
      await context.close();
    }
  });
}

// ── 4. disabled primary actions explain themselves ──────────────────────────

for (const locale of ["en", "ar"] as const) {
  test(`@prepkit-61-p2 ${locale} disabled actions name their reason: question, catalog loading, catalog error, key, offline`, async ({
    browser,
  }, testInfo) => {
    test.setTimeout(240_000);
    const m = catalog(locale);
    const b = m.practice.setupFlow.blocked;
    const db = sql();
    const context = await newContext(
      browser,
      testInfo.project.name,
      locale,
      "blocked",
    );
    await stubProvider(context);
    const models = await stubModels(context);
    let release!: () => void;
    models.hold = new Promise<void>((resolve) => {
      release = resolve;
    });
    const key = syntheticKey();
    try {
      await seed(context, email("blocked", testInfo.project.name, locale));
      const page = await context.newPage();
      const w = watch(page);
      w.expectNegative(/interview\.models/, 500);
      w.expectNegative(/interview\.models/, 207);
      await page.goto(`/${locale}/member/interviews`);
      await practiceMounted(page);
      // No question.
      await chooseSource(page, m, "catalog");
      await expectBlocked(primary(page, m, "question"), b.question);
      await chooseSource(page, m, "interviewer");
      // Catalog still loading: no model yet (the model is on Connect).
      await toSettings(page, m);
      await toConnect(page, m);
      const next = reviewButton(page, m);
      await expectBlocked(next, b.catalogLoading);
      await axe(page, `${locale} connect step while the model list loads`);
      release();
      models.hold = null;
      await expectBlocked(next, b.key);
      // Catalog blocked: a failed read keeps the step closed, with Retry.
      models.fail = true;
      await page.reload();
      await practiceMounted(page);
      await expect(step(page, "connect")).toBeVisible();
      await expect(page.locator("[data-practice-model-error]")).toBeVisible({
        timeout: 30_000,
      });
      await expectBlocked(next, b.catalogError);
      models.fail = false;
      await page
        .locator("[data-practice-model-error]")
        .getByRole("button", { name: m.practice.models.retry })
        .click();
      // No key.
      await expectBlocked(next, b.key);
      // Offline.
      await page.locator("#practice-secret").fill(key);
      await expect(next).toBeEnabled({ timeout: 30_000 });
      await context.setOffline(true);
      await expectBlocked(next, b.offline);
      await context.setOffline(false);
      await expect(next).toBeEnabled();
      expect(w.errors).toEqual([]);
    } finally {
      await db.end({ timeout: 5 });
      await context.close();
    }
  });
}

// ── 6. /questions index ─────────────────────────────────────────────────────

for (const locale of ["en", "ar"] as const) {
  test(`@prepkit-61-p2 ${locale} /questions filters, noindex variants, unknown values, Save and Random`, async ({
    browser,
  }, testInfo) => {
    test.setTimeout(240_000);
    const m = catalog(locale);
    const q = m.questions;
    const db = sql();
    const context = await newContext(
      browser,
      testInfo.project.name,
      locale,
      "questions",
    );
    try {
      const page = await context.newPage();
      const w = watch(page);
      const robots = page.locator('meta[name="robots"]');
      const canonical = page.locator('link[rel="canonical"]');

      // Unfiltered: indexable, canonical, eight cards.
      const index = await page.goto(`/${locale}/questions`);
      expect(index?.status()).toBe(200);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(
        q.heading,
      );
      await expect(page.locator("main article")).toHaveCount(8);
      await expect(canonical).toHaveAttribute(
        "href",
        new RegExp(`/${locale}/questions$`),
      );
      expect((await robots.getAttribute("content")) ?? "index").not.toMatch(
        /noindex/,
      );
      await page.waitForLoadState("networkidle");
      await axe(page, `${locale} /questions`);

      // Mode filter through the GET form.
      const form = page.locator("form[aria-labelledby=pk-question-filters]");
      await form.getByLabel(q.filters.mode).selectOption("technical");
      await form.getByRole("button", { name: q.filters.apply }).click();
      await page.waitForURL(/mode=technical/);
      await expect(page.locator("main article")).toHaveCount(8);
      await expect(robots).toHaveAttribute("content", /noindex/);
      await expect(canonical).toHaveAttribute(
        "href",
        new RegExp(`/${locale}/questions$`),
      );
      await page.waitForLoadState("networkidle");
      await axe(page, `${locale} /questions?mode=technical`);

      for (const [query, expected] of [
        ["mode=behavioral", 0],
        ["mode=system_design", 0],
        ["difficulty=easy", 8],
        ["difficulty=hard", 0],
        ["topic=arrays", 8],
        ["topic=graphs", 0],
        [`company=${COMPANY_SLUG}`, 8],
        [
          `company=${COMPANY_SLUG}&mode=technical&difficulty=easy&topic=arrays`,
          8,
        ],
      ] as const) {
        const response = await page.goto(`/${locale}/questions?${query}`);
        expect(response?.status(), query).toBe(200);
        await expect(page.locator("main article"), query).toHaveCount(expected);
        if (expected === 0)
          await expect(page.getByText(q.noMatchTitle)).toBeVisible();
        await expect(robots, query).toHaveAttribute("content", /noindex/);
        await expect(page.getByText(q.ignoredNotice)).toHaveCount(0);
      }

      // Unknown, malformed and repeated values: dropped, said, not echoed.
      const hostile = "zz<script>x</script>";
      const response = await page.goto(
        `/${locale}/questions?mode=bogus&difficulty=${encodeURIComponent(hostile)}&topic=not-a-topic&company=no-such-company&page=abc&mode=technical`,
      );
      expect(response?.status()).toBe(200);
      await expect(page.getByText(q.ignoredNotice)).toBeVisible();
      await expect(page.locator("main article")).toHaveCount(8);
      const mainHtml = await page.locator("main").innerHTML();
      for (const value of [
        hostile,
        "<script>x",
        "no-such-company",
        "not-a-topic",
        "bogus",
      ])
        expect(mainHtml, value).not.toContain(value);
      await expect(robots).toHaveAttribute("content", /noindex/);

      // Random as a visitor: one matching question with Practice this.
      await page.goto(`/${locale}/questions?mode=technical`);
      await page.waitForLoadState("networkidle");
      await page.getByRole("button", { name: q.random.action }).click();
      await expect(page.getByText(q.random.resultHeading)).toBeVisible();
      await expect(
        page.locator(
          `section[aria-labelledby=pk-random-question] a[href*="/member/interviews?mode=technical&question=p32-directory-question-"]`,
        ),
      ).toHaveCount(1);

      // Member: Save writes a question favorite.
      const userId = await seed(
        context,
        email("questions", testInfo.project.name, locale),
      );
      const ids = await questionIds(db);
      await page.goto(`/${locale}/questions`);
      await page.waitForLoadState("networkidle");
      const save = page
        .locator("main article")
        .first()
        .locator("button[aria-pressed]");
      await expect(save).toBeEnabled();
      await expect(save).toHaveAttribute("aria-pressed", "false");
      await save.click();
      await expect(save).toHaveAttribute("aria-pressed", "true");
      await expect
        .poll(
          async () =>
            (
              await db`select 1 from prepkit_favorites
              where user_id = ${userId} and target_type = 'question'
                and target_id = ${ids[QUESTION_SLUG(0)] as string}`
            ).length,
        )
        .toBe(1);
      await page.reload();
      await page.waitForLoadState("networkidle");
      await expect(save).toHaveAttribute("aria-pressed", "true");

      // Every matching question practiced in the last 40 sessions: exhausted.
      for (let n = 0; n < 8; n += 1)
        await seedReportedSession(db, userId, {
          startedAt: new Date(Date.UTC(2026, 9, 1, 8, n)).toISOString(),
          questionId: ids[QUESTION_SLUG(n)],
        });
      await page.getByRole("button", { name: q.random.action }).click();
      await expect(page.getByText(q.random.exhaustedTitle)).toBeVisible();
      await expect(page.getByText(q.random.exhaustedBody)).toBeVisible();
      // The practice picker states the same pool honestly.
      await stubModels(context);
      await page.goto(`/${locale}/member/interviews`);
      await practiceMounted(page);
      await chooseSource(page, m, "catalog");
      await page
        .getByRole("button", { name: m.practice.setupFlow.picker.random })
        .click();
      await expect(
        page.getByText(m.practice.setupFlow.picker.exhausted),
      ).toBeVisible();
      expect(w.errors).toEqual([]);
    } finally {
      await db.end({ timeout: 5 });
      await context.close();
    }
  });
}

// ── 7. practice history ─────────────────────────────────────────────────────

for (const locale of ["en", "ar"] as const) {
  test(`@prepkit-61-p2 ${locale} history: owner-only list, keyset pages, foreign ids fail closed, idempotent delete`, async ({
    browser,
  }, testInfo) => {
    test.setTimeout(240_000);
    const m = catalog(locale);
    const h = m.member.history;
    const db = sql();
    const owner = await newContext(
      browser,
      testInfo.project.name,
      locale,
      "history-owner",
    );
    const other = await newContext(
      browser,
      testInfo.project.name,
      locale,
      "history-other",
    );
    await stubModels(owner);
    await stubProvider(owner);
    try {
      const ownerId = await seed(
        owner,
        email("history-a", testInfo.project.name, locale),
      );
      const otherId = await seed(
        other,
        email("history-b", testInfo.project.name, locale),
      );
      const secretMarker = `FOREIGN-${randomUUID().slice(0, 8)}`;
      const foreign = await seedReportedSession(db, otherId, {
        startedAt: "2026-10-02T10:00:00.000Z",
        scores: {
          correctness: 4,
          communication: 4,
          tradeoffs: 4,
          ai_fluency: 4,
        },
        marker: secretMarker,
      });
      const mine: string[] = [];
      for (let n = 0; n < 23; n += 1)
        mine.push(
          await seedReportedSession(db, ownerId, {
            // Two sessions share a timestamp to exercise the id tie-break.
            startedAt: new Date(
              Date.UTC(2026, 9, 2, 9, n === 22 ? 21 : n),
            ).toISOString(),
            scores:
              n % 2
                ? {
                    correctness: 3,
                    communication: null,
                    tradeoffs: 2,
                    ai_fluency: null,
                  }
                : null,
          }),
        );

      const page = await owner.newPage();
      const w = watch(page);
      const response = await page.goto(`/${locale}/member/interviews/history`);
      expect(response?.status()).toBe(200);
      await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
        "content",
        /noindex/,
      );
      const sessionLinks = () =>
        page
          .locator('main a[href*="/member/interviews?session="]')
          .evaluateAll((links) =>
            links.map(
              (link) =>
                new URL((link as HTMLAnchorElement).href).searchParams.get(
                  "session",
                ) ?? "",
            ),
          );
      // The list can stream in after the load event; wait for it.
      await expect(
        page.locator('main a[href*="/member/interviews?session="]'),
      ).toHaveCount(20, { timeout: 30_000 });
      const first = await sessionLinks();
      expect(first).toHaveLength(20);
      await expect(
        page.getByText(m.interview.notAssessed).first(),
      ).toBeVisible();
      // Only this member's reports feed the trends.
      const trends = page.locator("section[aria-labelledby=pk-history-trends]");
      await expect(trends.getByRole("row")).toHaveCount(12);
      await page.waitForLoadState("networkidle");
      await axe(page, `${locale} history`);

      // P2-D1: same-route search-param client navigation could stall in
      // Next 15.5, so pagination is a plain link: the click must commit.
      const older = page.getByRole("link", { name: h.older });
      const olderHref = (await older.getAttribute("href")) ?? "";
      expect(olderHref).toMatch(/[?&]cursor=/);
      await older.scrollIntoViewIfNeeded();
      await page.waitForLoadState("networkidle");
      await older.click();
      await page.waitForURL(/cursor=/, { timeout: 15_000 });
      await page.waitForLoadState("networkidle");
      await expect(
        page.locator('main a[href*="/member/interviews?session="]'),
      ).toHaveCount(3, { timeout: 30_000 });
      const second = await sessionLinks();
      expect(second).toHaveLength(3);
      const all = [...first, ...second];
      expect(new Set(all).size).toBe(23);
      expect(all.sort()).toEqual([...mine].sort());
      expect(all).not.toContain(foreign);
      await expect(page.getByRole("link", { name: h.newest })).toBeVisible();
      await expect(page.locator("main")).not.toContainText(secretMarker);

      // A forged or malformed cursor falls back to the newest page.
      await page.goto(
        `/${locale}/member/interviews/history?cursor=${encodeURIComponent("not-a-cursor")}`,
      );
      await expect(page.getByText(h.cursorInvalid)).toBeVisible();
      await expect(
        page.locator('main a[href*="/member/interviews?session="]'),
      ).toHaveCount(20, { timeout: 30_000 });
      expect(await sessionLinks()).toEqual(first);

      // Another member's session id opens nothing and discloses nothing.
      w.expectNegative(/interview\.read/, 404);
      await page.goto(`/${locale}/member/interviews?session=${foreign}`);
      await practiceMounted(page);
      await expect(page.locator('section[role="alert"]')).toContainText(
        m.practice.errors.gone,
      );
      await expect(page.locator("main")).not.toContainText(secretMarker);
      await expect(page.getByRole("log")).toHaveCount(0);
      await expect(page.getByRole("table")).toHaveCount(0);
      const read = await page.request.get(
        `/api/trpc/interview.read?input=${encodeURIComponent(JSON.stringify({ sessionId: foreign }))}`,
      );
      expect(read.status()).toBe(404);
      expect(await read.text()).not.toContain(secretMarker);

      // Delete one owned session through the UI, then replay: idempotent.
      await page.goto(`/${locale}/member/interviews/history`);
      await page.waitForLoadState("networkidle");
      const target = first[0] as string;
      const item = page.locator("main li").filter({
        has: page.locator(`a[href*="session=${target}"]`),
      });
      await item
        .getByRole("button", { name: m.member.dashboard.interviewDelete })
        .click();
      await item
        .getByRole("button", { name: m.member.privacy.deleteConfirm })
        .click();
      await expect(
        page.locator(`main a[href*="session=${target}"]`),
      ).toHaveCount(0, {
        timeout: 30_000,
      });
      expect(
        await db`select 1 from prepkit_interview_sessions where id = ${target}`,
      ).toHaveLength(0);
      for (const sessionId of [target, foreign]) {
        const replay = await page.request.post("/api/trpc/interview.delete", {
          data: { sessionId },
        });
        expect(replay.status(), `delete ${sessionId}`).toBeLessThan(300);
      }
      // Deleting another member's id changes nothing for them.
      expect(
        await db`select 1 from prepkit_interview_sessions where id = ${foreign}`,
      ).toHaveLength(1);
      await page.reload();
      await page.waitForLoadState("networkidle");
      await expect.poll(async () => (await sessionLinks()).length).toBe(20);

      // Overview Recent practice links to the history page.
      await page.goto(`/${locale}/member`);
      await page
        .getByRole("link", { name: m.member.dashboard.interviewsViewAll })
        .click();
      await page.waitForURL(`**/${locale}/member/interviews/history`);
      expect(w.errors).toEqual([]);
    } finally {
      await db.end({ timeout: 5 });
      await owner.close();
      await other.close();
    }
  });

  test(`@prepkit-61-p2 ${locale} history: trends with not-assessed gaps and a table equivalent`, async ({
    browser,
  }, testInfo) => {
    test.setTimeout(180_000);
    const m = catalog(locale);
    const h = m.member.history;
    const db = sql();
    const context = await newContext(
      browser,
      testInfo.project.name,
      locale,
      "history-trends",
    );
    try {
      const userId = await seed(
        context,
        email("history-trends", testInfo.project.name, locale),
      );
      const scores = [
        { correctness: 2, communication: 3, tradeoffs: null, ai_fluency: 1 },
        { correctness: 3, communication: null, tradeoffs: 2, ai_fluency: null },
        { correctness: 4, communication: 3, tradeoffs: 3, ai_fluency: null },
      ];
      for (const [n, set] of scores.entries())
        await seedReportedSession(db, userId, {
          startedAt: new Date(Date.UTC(2026, 9, n + 1, 12)).toISOString(),
          scores: set,
        });
      // A session without a report adds no trend point.
      await seedReportedSession(db, userId, {
        startedAt: "2026-10-02T18:00:00.000Z",
        scores: null,
      });
      const page = await context.newPage();
      const w = watch(page);
      await page.goto(`/${locale}/member/interviews/history`);
      const trends = page.locator("section[aria-labelledby=pk-history-trends]");
      await expect(trends.getByText(h.trends.gapNote)).toBeVisible();
      await expect(trends.locator("article")).toHaveCount(1);
      const table = trends.getByRole("table");
      await expect(table.getByRole("row")).toHaveCount(4);
      await expect(table.getByRole("columnheader")).toHaveCount(5);
      // Four gaps, written out; never a zero.
      await expect(table.getByRole("cell", { name: h.trends.gap })).toHaveCount(
        4,
      );
      await expect(table).not.toContainText(
        m.practice.score.replace("{score}", "0"),
      );
      await expect(trends.locator("svg[data-sparkline]")).toHaveCount(4);
      // ai_fluency average uses the one assessed score only.
      const nf = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
      await expect(trends).toContainText(
        h.trends.average.replace("{value}", nf.format(1)),
      );
      await expect(trends).toContainText(
        h.trends.average.replace("{value}", nf.format(3)),
      );
      await page.waitForLoadState("networkidle");
      await axe(page, `${locale} history (trends)`);
      expect(w.errors).toEqual([]);
    } finally {
      await db.end({ timeout: 5 });
      await context.close();
    }
  });
}

// ── 8. model combobox keyboard, remembered and retired models ───────────────

test("@prepkit-61-p2 en model combobox: type to filter, arrows/Enter, Escape keeps focus, remembered and retired models", async ({
  browser,
}, testInfo) => {
  test.setTimeout(180_000);
  const m = catalog("en");
  const context = await newContext(
    browser,
    testInfo.project.name,
    "en",
    "combobox",
  );
  await stubProvider(context);
  await stubModels(context);
  try {
    await seed(context, email("combobox", testInfo.project.name, "en"));
    const page = await context.newPage();
    const w = watch(page);
    await page.goto("/en/member/interviews");
    await practiceMounted(page);
    await toSettings(page, m);
    await toConnect(page, m);
    const input = combobox(page);
    await expect(input).toHaveValue(LABEL_DEFAULT, {
      timeout: 30_000,
    });
    const listbox = page.getByRole("listbox");

    // Type to filter: "sol" leaves one option in the All models group.
    // The closed field shows the selected label; clear it to search.
    await input.fill("");
    await page.keyboard.type("sol");
    await expect(input).toHaveAttribute("aria-expanded", "true");
    await expect(listbox.getByRole("option")).toHaveCount(1);
    await expect(page.locator("[data-practice-model-count]")).toHaveText(
      /1 model/,
    );
    await expect(listbox.getByRole("group")).toHaveCount(1);
    await expect(listbox.getByRole("group")).toHaveAccessibleName(
      m.practice.models.all,
    );
    // No match.
    await page.keyboard.type("zzz");
    await expect(page.getByText(m.practice.models.noResults)).toBeVisible();
    for (let i = 0; i < 3; i += 1) await page.keyboard.press("Backspace");

    // ArrowDown moves the active descendant; Enter selects; focus stays.
    await page.keyboard.press("ArrowDown");
    const active = await input.getAttribute("aria-activedescendant");
    expect(active).toBeTruthy();
    await expect(page.locator(`[id="${active}"]`)).toContainText(MODEL_SOL);
    await page.keyboard.press("Enter");
    await expect(input).toHaveAttribute("aria-expanded", "false");
    await expect(listbox).toBeHidden();
    await expect(input).toBeFocused();
    await expect(input).toHaveValue(LABEL_SOL);

    // Escape closes the open list and leaves focus on the combobox.
    await page.keyboard.press("ArrowDown");
    await expect(listbox).toBeVisible();
    // P2.6: exactly two groups, Recommended and All models.
    await expect(listbox.getByRole("group")).toHaveCount(2);
    await expect(listbox.getByRole("group").first()).toHaveAccessibleName(
      m.practice.models.recommended,
    );
    await page.keyboard.press("Escape");
    await expect(listbox).toBeHidden();
    await expect(input).toHaveAttribute("aria-expanded", "false");
    await expect(input).toBeFocused();
    await expect(input).toHaveValue(LABEL_SOL);
    expect(
      await page.evaluate(() =>
        localStorage.getItem("prepkit.practice.model.v1"),
      ),
    ).toBe(MODEL_SOL);

    // A new tab (no per-tab setup) restores the remembered eligible model.
    const tab = await context.newPage();
    const w2 = watch(tab);
    await tab.goto("/en/member/interviews");
    await practiceMounted(tab);
    await toSettings(tab, m);
    await toConnect(tab, m);
    await expect(combobox(tab)).toHaveValue(LABEL_SOL, {
      timeout: 30_000,
    });
    await expect(tab.locator("[data-practice-model-notice]")).toHaveCount(0);
    // A retired remembered id falls back with a visible notice.
    await tab.evaluate(() =>
      localStorage.setItem(
        "prepkit.practice.model.v1",
        "retired-vendor/old-model",
      ),
    );
    const third = await context.newPage();
    const w3 = watch(third);
    await third.goto("/en/member/interviews");
    await practiceMounted(third);
    await toSettings(third, m);
    await toConnect(third, m);
    const notice = third.locator("[data-practice-model-notice]");
    await expect(notice).toBeVisible({ timeout: 30_000 });
    await expect(notice).toContainText("retired-vendor/old-model");
    await expect(notice).toContainText(MODEL_DEFAULT);
    await expect(combobox(third)).toHaveValue(LABEL_DEFAULT);
    expect([...w.errors, ...w2.errors, ...w3.errors]).toEqual([]);
  } finally {
    await context.close();
  }
});

// ── 9. landing draft survives the three-step setup ──────────────────────────

for (const locale of ["en", "ar"] as const) {
  test(`@prepkit-61-p2 ${locale} landing answer -> magic link -> restored at step 1 as the chosen question, kept through Back/Next and refresh`, async ({
    browser,
  }, testInfo) => {
    test.setTimeout(180_000);
    const m = catalog(locale);
    const db = sql();
    const context = await newContext(
      browser,
      testInfo.project.name,
      locale,
      "landing",
    );
    const traffic = recordTraffic(context);
    const provider = await stubProvider(context);
    await stubModels(context);
    try {
      const page = await context.newPage();
      const w = watch(page);
      const token = `P61P2-${randomUUID().slice(0, 8)}`;
      const answer =
        locale === "ar"
          ? `${token} سأستخدم جدول تجزئة ثم أرجع الفهرسين`
          : `${token} I'd use a hash map and return both indices`;
      await page.goto(`/${locale}`);
      await page.waitForLoadState("networkidle");
      const section = page.locator("#pk-landing-try");
      await section.scrollIntoViewIfNeeded();
      await section
        .getByLabel(m.landing.practice.try.label)
        .first()
        .fill(answer);
      await section
        .getByRole("button", { name: m.landing.practice.try.submit })
        .first()
        .click();
      const dialog = page.getByRole("dialog");
      await expect(dialog).toBeVisible();
      const address = email("landing", testInfo.project.name, locale);
      await dialog.getByLabel(m.account.signIn.emailLabel).fill(address);
      await dialog
        .getByRole("button", { name: m.account.signIn.submit })
        .click();
      await page.waitForURL("**/sign-in/sent**");
      const next = new URL(page.url()).searchParams.get("next") ?? "";
      const linkToken = await knownMagicLinkToken(db, address);
      await page.goto(
        `/${locale}/sign-in/verify?token=${linkToken}&next=${encodeURIComponent(next)}`,
        { waitUntil: "commit" },
      );
      await page.waitForURL("**/member/interviews?**");
      await practiceMounted(page);

      const composer = page.locator("#practice-first-message");
      const landingSource = page.getByRole("radio", {
        name: m.practice.setupFlow.source.landing,
      });
      const check = async () => {
        await expect(composer).toHaveValue(new RegExp(escapeRegExp(answer)));
        await expect(landingSource).toBeChecked();
        await expect(choice(page, m.interview.modes.technical)).toBeChecked();
        // Never asked to choose another question.
        await expect(primary(page, m, "question")).toBeEnabled();
        await expect(page.locator("[data-practice-block]")).toHaveCount(0);
      };
      await expect(step(page, "question")).toBeVisible();
      await check();
      await toSettings(page, m);
      await toConnect(page, m);
      await expect(composer).toHaveValue(new RegExp(escapeRegExp(answer)));
      await page
        .getByRole("button", { name: m.practice.setupFlow.back, exact: true })
        .click();
      await page
        .getByRole("button", { name: m.practice.setupFlow.back, exact: true })
        .click();
      await check();
      await page.reload();
      await practiceMounted(page);
      await check();
      expect(provider.calls).toEqual([]);
      for (const item of traffic)
        expect(
          item.url.includes(token) || item.body.includes(token),
          item.url,
        ).toBe(false);
      expect(w.errors).toEqual([]);
    } finally {
      await db.end({ timeout: 5 });
      await context.close();
    }
  });
}
