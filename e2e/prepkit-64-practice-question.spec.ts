import { randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";

import type { BrowserContext } from "@playwright/test";
import postgres from "postgres";
import { expect, test } from "./support/test";

/**
 * Prompt 64 P1-1: one click from a PrepKit practice question starts a
 * session on that exact question. Signed out, the click goes through
 * sign-in and returns to the same question; the key step comes before the
 * session; the session opens with the question. OpenRouter is stubbed in
 * the browser; the key never reaches PrepKit.
 */
const seedSecret = process.env.E2E_SEED_SECRET;
const databaseUrl = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
const PROVIDER_URL = "https://openrouter.ai/api/v1/chat/completions";
const KEY_TEST_PROMPT = "Reply with the single word OK.";

test.skip(
  ({ browserName }) => browserName !== "chromium",
  "The handoff is engine independent; the wizard runs on every engine elsewhere.",
);

function sse(text: string) {
  const chunk = (delta: object, finish: string | null, usage?: object) =>
    `data: ${JSON.stringify({ id: "recorded", object: "chat.completion.chunk", created: 0, model: "recorded/text", choices: [{ index: 0, delta, finish_reason: finish }], ...(usage ? { usage } : {}) })}\n\n`;
  return `${chunk({ role: "assistant", content: text }, null)}${chunk({}, "stop", { prompt_tokens: 12, completion_tokens: 8, total_tokens: 20 })}data: [DONE]\n\n`;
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
      body: JSON.stringify({
        id: "recorded",
        object: "chat.completion",
        created: 0,
        model: "recorded/text",
        choices: [
          {
            index: 0,
            message: { role: "assistant", content: "OK" },
            finish_reason: "stop",
          },
        ],
        usage: { prompt_tokens: 12, completion_tokens: 1, total_tokens: 13 },
      }),
    });
  });
  return calls;
}

test("@prepkit-64 practice question → sign-in → key step → session on that question", async ({
  browser,
}) => {
  test.setTimeout(300_000);
  expect(seedSecret, "E2E_SEED_SECRET is required").toBeTruthy();
  expect(databaseUrl, "DATABASE_URL is required").toBeTruthy();
  const m = JSON.parse(readFileSync("messages/en.json", "utf8")).prepkit;
  const sql = postgres(databaseUrl as string, { max: 1, prepare: false });
  let slug = "";
  let title = "";
  try {
    const [row] = await sql<{ slug: string; title: string }[]>`
      select slug, copies->'en'->>'title' as title
      from prepkit_original_questions
      where status = 'approved' and kind = 'system_design'
      order by slug limit 1`;
    expect(row, "an approved system design practice question").toBeTruthy();
    slug = row!.slug;
    title = row!.title;
  } finally {
    await sql.end({ timeout: 5 });
  }

  const context = await browser.newContext({ reducedMotion: "reduce" });
  context.setDefaultNavigationTimeout(90_000);
  context.setDefaultTimeout(60_000);
  const reply = "Which limits would you set per client?";
  const calls = await stubProvider(context, reply);
  const page = await context.newPage();

  // Signed out: the CTA goes through sign-in with the question kept.
  await page.goto(`/en/questions/practice/${slug}`);
  const cta = page.getByRole("link", {
    name: m.originalQuestions.detail.practiceCta,
  });
  await expect(cta).toHaveAttribute(
    "href",
    `/en/member/interviews?mode=system_design&question=${slug}`,
  );
  await cta.click();
  await page.waitForURL(/\/en\/sign-in\?next=/);
  const next = new URL(page.url()).searchParams.get("next") ?? "";
  expect(next).toBe(
    `/en/member/interviews?mode=system_design&question=${slug}`,
  );

  // Signing in (seeded) returns to the same question.
  const seeded = await context.request.post("/api/test/seed-session", {
    headers: { "x-e2e-seed-secret": seedSecret as string },
    data: {
      email: `p64-question-${randomUUID().slice(0, 8)}@example.test`,
    },
  });
  expect(seeded.ok()).toBe(true);
  await page.goto(next);
  await page.locator("[data-practice-setup]").first().waitFor();
  await expect(
    page.getByRole("radiogroup", { name: m.practice.mode }).getByRole("radio", {
      name: m.interview.modes.system_design,
      exact: true,
    }),
  ).toBeChecked();
  await expect(page.locator('[data-practice-step="question"]')).toContainText(
    title,
  );

  // Settings, then the key step before any session.
  await page
    .getByRole("button", { name: m.practice.setupFlow.next.question })
    .click();
  await page
    .getByRole("button", { name: m.practice.setupFlow.next.settings })
    .click();
  const field = page.locator("#practice-secret");
  await expect(field).toBeVisible();
  const key = `sk-or-v1-${randomBytes(32).toString("hex")}`;
  await field.fill(key);
  await page.getByRole("button", { name: m.practice.key.test }).click();
  await expect(page.locator("[data-practice-key-outcome]")).toHaveText(
    m.practice.key.outcomes.success,
  );
  await page
    .getByRole("button", { name: m.practice.wizard.nextReview })
    .click();
  await page.getByRole("button", { name: m.practice.start }).click();

  // The session opens on that exact question.
  const composer = page.getByLabel(m.practice.answer);
  await expect(composer).toBeVisible({ timeout: 60_000 });
  await expect(composer).toHaveValue(
    new RegExp(title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")),
  );
  await page.getByRole("button", { name: m.practice.send }).click();
  await expect(page.getByRole("log")).toContainText(title, { timeout: 60_000 });
  await expect(page.getByRole("log")).toContainText(reply);
  expect(calls).toEqual(["test", "turn"]);
  const stored = await page.evaluate(() =>
    JSON.stringify([
      Object.entries(localStorage),
      Object.entries(sessionStorage),
      document.cookie,
      location.href,
    ]),
  );
  expect(stored.includes(key)).toBe(false);
  await context.close();
});
