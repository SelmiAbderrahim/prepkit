/**
 * Prompt 70 Phase 5 ("N") helpers: synthetic accounts, the disposable
 * database, recorded provider doubles, and request recording.
 *
 * Nothing here reaches a real provider: every browser call to openrouter.ai
 * is answered by a stub, keys are synthetic `sk-or-v1-` values,
 * and accounts are unique `@example.test` addresses (a reserved domain the
 * mail guard never delivers to).
 */
import { randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";

import type { Browser, BrowserContext, Request } from "@playwright/test";
import { expect } from "@playwright/test";
import postgres from "postgres";

export const seedSecret = process.env.E2E_SEED_SECRET;
export const databaseUrl =
  process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;

export const PROVIDER_URL = "https://openrouter.ai/api/v1/chat/completions";
export const KEY_TEST_PROMPT = "Reply with the single word OK.";
export const MODEL_ID = "openai/gpt-6-luna";
export const MODEL_LABEL = "OpenAI: GPT-6 Luna";

type Catalog = Record<string, any>;
export function messages(locale: "en" | "ar" = "en"): Catalog {
  return JSON.parse(readFileSync(`messages/${locale}.json`, "utf8"));
}

export function sql() {
  expect(databaseUrl, "TEST_DATABASE_URL or DATABASE_URL").toBeTruthy();
  return postgres(databaseUrl as string, { max: 1, prepare: false });
}

let ipCounter = 0;
/** One client address per context, so per-IP limits never couple tests. */
export function clientIp(label: string) {
  ipCounter += 1;
  let hash = ipCounter;
  for (const char of `${label}-${process.pid}`)
    hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  const address = `203.0.113.${1 + (hash % 250)}`;
  return { "x-real-ip": address, "x-forwarded-for": address };
}

export function syntheticEmail(label: string) {
  return `p70n-${label}-${randomUUID().slice(0, 12)}@example.test`;
}

export function syntheticKey() {
  return `sk-or-v1-${randomBytes(32).toString("hex")}`;
}

export async function newContext(
  browser: Browser,
  label: string,
  options: Parameters<Browser["newContext"]>[0] = {},
) {
  const context = await browser.newContext({
    locale: "en-US",
    reducedMotion: "reduce",
    ...options,
    extraHTTPHeaders: {
      ...clientIp(label),
      ...(options.extraHTTPHeaders ?? {}),
    },
  });
  context.setDefaultNavigationTimeout(90_000);
  context.setDefaultTimeout(30_000);
  return context;
}

export async function seedAccount(
  context: BrowserContext,
  label: string,
  role: "user" | "moderator" | "admin" = "user",
) {
  expect(seedSecret, "E2E_SEED_SECRET is required").toBeTruthy();
  const email = syntheticEmail(label);
  const response = await context.request.post("/api/test/seed-session", {
    headers: { "x-e2e-seed-secret": seedSecret as string },
    data: { email, prepkitRole: role },
  });
  expect(response.ok(), `seed ${label}`).toBe(true);
  const body = (await response.json()) as { user: { id: string } };
  return { email, userId: body.user.id };
}

// ── traffic ─────────────────────────────────────────────────────────────────

export type Traffic = {
  method: string;
  url: string;
  body: string;
  headers: string;
};

export function recordTraffic(context: BrowserContext): Traffic[] {
  const traffic: Traffic[] = [];
  context.on("request", (request: Request) => {
    let body = "";
    try {
      body = request.postData() ?? "";
    } catch {
      body = "";
    }
    traffic.push({
      method: request.method(),
      url: request.url(),
      body,
      headers: JSON.stringify(request.headers()),
    });
  });
  return traffic;
}

/** Every request to the PrepKit origin: no key in its URL, headers or body. */
export function appRequestsWithKey(
  traffic: Traffic[],
  appOrigin: string,
  key: string,
) {
  const secrets = [key, key.slice("sk-or-v1-".length)];
  return traffic.filter((item) => {
    if (new URL(item.url).origin !== appOrigin) return false;
    const text = `${item.url}\n${item.headers}\n${item.body}`;
    return secrets.some(
      (secret) =>
        text.includes(secret) || text.includes(encodeURIComponent(secret)),
    );
  });
}

// ── recorded OpenRouter double ──────────────────────────────────────────────

export type TranscriptTurn = { id: string; role: string; content: string };
export type ProviderStub = {
  calls: { kind: "test" | "turn" | "report"; authorization: string }[];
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

export function notAssessed() {
  return { status: "not_assessed", score: null, evidence: [], tips: [] };
}

/** A report that grades communication on an exact member quote. */
export function quotedReport(transcript: TranscriptTurn[]) {
  const member = transcript.find((turn) => turn.role === "user");
  const report: Record<string, unknown> = {
    correctness: notAssessed(),
    communication: member
      ? {
          status: "assessed",
          score: 3,
          evidence: [
            { turnId: member.id, excerpt: member.content.slice(0, 24) },
          ],
          tips: ["Name the trade-off before the detail."],
        }
      : notAssessed(),
    tradeoffs: notAssessed(),
    ai_fluency: notAssessed(),
  };
  report.notAssessed = ["correctness", "tradeoffs", "ai_fluency"].concat(
    member ? [] : ["communication"],
  );
  return report;
}

/** Every browser call to openrouter.ai is answered here; nothing leaves. */
export async function stubProvider(
  context: BrowserContext,
): Promise<ProviderStub> {
  const stub: ProviderStub = {
    calls: [],
    failNext: [],
    turnReplies: [],
    report: quotedReport,
  };
  await context.route(/^https:\/\/openrouter\.ai\//, async (route) => {
    const request = route.request();
    if (request.method() === "OPTIONS")
      return route.fulfill({ status: 204, body: "" });
    const authorization = request.headers().authorization ?? "";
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
    if (kind === "test")
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: completion("OK"),
      });
    if (kind === "turn") {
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

const MOCK_MODELS = {
  models: [
    {
      id: MODEL_ID,
      label: MODEL_LABEL,
      inputPricePer1k: "0.0001",
      outputPricePer1k: "0.0005",
      contextLength: 400000,
      outputLimit: "max_tokens",
      recommended: true,
      rank: 1,
    },
  ],
  stale: false,
  fetchedAt: "2026-12-14T00:00:00.000Z",
};

/**
 * Serve `interview.models` (alone or inside a tRPC batch) from a recorded
 * catalog, passing the other procedures of a batch to the server. The server
 * would otherwise fetch OpenRouter's public model list.
 */
export async function stubModels(context: BrowserContext) {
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
