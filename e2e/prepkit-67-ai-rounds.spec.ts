import { readFileSync } from "node:fs";

import postgres from "postgres";
import { expect, test } from "./support/test";

import {
  databaseUrl,
  enterKey,
  seedMember,
  stubProvider,
  syntheticKey,
} from "./support/prompt67";

/**
 * Prompt 67 Phase 5: AI-allowed rounds. The public library, Free gating, a
 * review round (findings locked before the answer key, graded with the
 * member's key) and a direct-and-verify round on the practice ledger.
 * OpenRouter is answered in the browser; the key never reaches PrepKit.
 */
const m = JSON.parse(readFileSync("messages/en.json", "utf8")).prepkit.rounds;
const REVIEW = "ts-paginate-listing-results";
const DIRECT = "ts-parse-duration-strings";
const LIBRARY = "ts-token-refresh-batch-loader";
const approved = [REVIEW, DIRECT, LIBRARY];
let previous: Array<{ slug: string; status: string }> = [];

async function withSql<T>(work: (sql: postgres.Sql) => Promise<T>) {
  expect(databaseUrl, "DATABASE_URL is required").toBeTruthy();
  const sql = postgres(databaseUrl as string, { max: 1, prepare: false });
  try {
    return await work(sql);
  } finally {
    await sql.end({ timeout: 5 });
  }
}

/** V.1: every request leaves for PrepKit's origin or the pinned OpenRouter API. */
function recordHosts(context: import("@playwright/test").BrowserContext) {
  const hosts = new Set<string>();
  context.on("request", (request) => hosts.add(new URL(request.url()).origin));
  return hosts;
}
function onlyOriginAndOpenRouter(hosts: Set<string>, origin: string) {
  for (const host of hosts)
    expect([new URL(origin).origin, "https://openrouter.ai"]).toContain(host);
}

test.describe("@prepkit-67 AI-allowed rounds", () => {
  test.describe.configure({ mode: "serial" });
  // The scenarios land as drafts; the disposable test database approves
  // three of them for the run and restores their status afterwards.
  test.beforeAll(async () => {
    previous = await withSql(async (sql) => {
      const rows = await sql<{ slug: string; status: string }[]>`
        select slug, status from prepkit_scenarios where slug in ${sql(approved)}`;
      expect(rows, "imported scenarios").toHaveLength(3);
      await sql`update prepkit_scenarios set status = 'approved' where slug in ${sql(approved)}`;
      return rows;
    });
  });
  test.afterAll(async () => {
    await withSql(async (sql) => {
      for (const row of previous)
        await sql`update prepkit_scenarios set status = ${row.status} where slug = ${row.slug}`;
    });
  });

  test("public library, and the same round for a member", async ({
    browser,
    baseURL,
  }) => {
    test.setTimeout(240_000);
    const context = await browser.newContext({ reducedMotion: "reduce" });
    context.setDefaultNavigationTimeout(120_000);
    const page = await context.newPage();
    await page.goto("/en/ai-rounds");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      m.library.heading,
    );
    await expect(page.locator("[data-recruiter-notice]")).toHaveText(
      m.library.recruiterNotice,
    );
    const cards = page.locator("[data-round-library] > li");
    await expect(cards).toHaveCount(3);
    await expect(cards.first()).toContainText(m.library.starter);
    await expect(cards.first()).toContainText("TypeScript");
    // Code never ships with the public index.
    expect(await page.content()).not.toContain("export function paginate");
    await page.goto("/en/ai-rounds?mode=direct_verify");
    await expect(cards).toHaveCount(1);

    await seedMember(context);
    await stubProvider(context, baseURL as string);
    await page.goto(`/en/member/ai-rounds/${LIBRARY}`);
    await expect(
      page.getByRole("button", { name: m.screen.start }),
    ).toBeVisible();
    await context.close();
  });

  test("review round: locked findings, then the report", async ({
    browser,
    baseURL,
  }) => {
    test.setTimeout(360_000);
    const context = await browser.newContext({ reducedMotion: "reduce" });
    context.setDefaultNavigationTimeout(120_000);
    context.setDefaultTimeout(60_000);
    const capture = await stubProvider(context, baseURL as string);
    const hosts = recordHosts(context);
    await seedMember(context);
    const key = syntheticKey();
    const page = await context.newPage();
    await page.goto(`/en/member/ai-rounds/${REVIEW}`);
    await enterKey(page, key);
    const start = page.getByRole("button", { name: m.screen.start });
    await expect(start).toBeEnabled({ timeout: 120_000 });
    await start.click();
    await expect(page.locator("[data-round-code]")).toBeVisible();
    await expect(page.locator("[data-round-code] ol")).toHaveAttribute(
      "dir",
      "ltr",
    );

    // Select lines 24 to 24 with the line buttons (the off-by-one page start).
    await page.getByRole("button", { name: "Select line 24" }).click();
    await page.getByRole("button", { name: "Select line 24" }).click();
    await page
      .getByRole("button", { name: "Add a finding for lines 24 to 24" })
      .click();
    await page
      .getByLabel(m.screen.fields.what)
      .fill("The start index skips the first page of results.");
    await page
      .getByLabel(m.screen.fields.why)
      .fill("Page 1 shows items 11 to 20, so members never see the first ten.");
    await page
      .getByLabel(m.screen.fields.fix)
      .fill("Use (current - 1) * pageSize.");
    await page
      .getByRole("textbox", { name: new RegExp(m.screen.plan) })
      .fill("Test that page 1 of 25 items returns items 1 to 10.");
    await page.getByRole("button", { name: m.screen.submit }).click();

    await expect(page.locator("[data-round-report]")).toBeVisible({
      timeout: 120_000,
    });
    await expect(page.locator('[data-report-group="caught"]')).toContainText(
      "Caught: 1",
    );
    await expect(page.locator('[data-report-group="missed"]')).toContainText(
      "Missed: 2",
    );
    await expect(page.locator("blockquote").first()).toContainText(
      "The start index skips",
    );
    // The key and provider request bodies went to the provider only.
    expect(capture.provider.length).toBeGreaterThan(0);
    for (const request of capture.origin) {
      expect(request.body).not.toContain(key);
      expect(request.body).not.toContain("untrustedAnswerKey");
    }
    onlyOriginAndOpenRouter(hosts, baseURL as string);
    // Reload: the stored report stays readable.
    await page.reload();
    await expect(page.locator("[data-round-report]")).toBeVisible({
      timeout: 120_000,
    });
    await context.close();
  });

  test("direct-and-verify round on the practice ledger", async ({
    browser,
    baseURL,
  }) => {
    test.setTimeout(360_000);
    const context = await browser.newContext({ reducedMotion: "reduce" });
    context.setDefaultNavigationTimeout(120_000);
    context.setDefaultTimeout(60_000);
    const capture = await stubProvider(context, baseURL as string, [
      "Here is the fix: total += Number(match[1]) * Math.roundUp(UNIT_MS[match[2]]);",
      "Extended: days are now supported with a new d unit.",
      "Optimized: the regular expression is now compiled once.",
    ]);
    const hosts = recordHosts(context);
    await seedMember(context);
    const key = syntheticKey();
    const page = await context.newPage();
    await page.goto(`/en/member/ai-rounds/${DIRECT}`);
    await enterKey(page, key);
    const start = page.getByRole("button", { name: m.screen.start });
    await expect(start).toBeEnabled({ timeout: 120_000 });
    await start.click();
    await expect(page.locator("[data-round-direct]")).toBeVisible();
    // Three phases: fix, extend, optimize, one directed prompt each.
    const phases = page.locator('[aria-current="step"]');
    const prompt = page.getByRole("textbox", {
      name: new RegExp(m.screen.prompt),
    });
    const steps = [
      ["Math.roundUp", "Check that tests cover days and reject unknown units."],
      [
        "days are now supported",
        "Keep the old behaviour for hours; show me the test.",
      ],
      [
        "compiled once",
        "Reject input with unknown units and add a failing test first.",
      ],
    ] as const;
    await expect(
      page.locator("ol li", { hasText: m.screen.phase.fix }),
    ).toHaveCount(1);
    for (const [index, [reply, text]] of steps.entries()) {
      await prompt.fill(text);
      await page.getByRole("button", { name: m.screen.send }).click();
      await expect(page.getByRole("log")).toContainText(reply, {
        timeout: 60_000,
      });
      if (index < steps.length - 1) {
        await page.getByRole("button", { name: m.screen.nextPhase }).click();
        await expect(phases).toContainText(
          [m.screen.phase.extend, m.screen.phase.optimize][index] as string,
        );
      }
    }
    await expect(
      page.getByRole("button", { name: m.screen.nextPhase }),
    ).toHaveCount(0);
    await page.getByRole("button", { name: m.screen.finish }).click();
    await expect(page.locator("[data-round-report]")).toBeVisible({
      timeout: 120_000,
    });
    await expect(page.locator("blockquote").first()).toContainText(
      "Reject input with unkno",
    );
    for (const request of capture.origin) {
      expect(request.body).not.toContain(key);
      // The assistant prompt and its scripted flaws go to OpenRouter only.
      expect(request.body).not.toContain("untrustedScript");
    }
    expect(
      capture.provider.every((call) => call.authorization === `Bearer ${key}`),
    ).toBe(true);
    onlyOriginAndOpenRouter(hosts, baseURL as string);
    await context.close();
  });
});
