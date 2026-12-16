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
 * Prompt 67 Phase 2, flow (2): a practice report becomes a drill, the drill
 * is answered and graded in the browser, and the rescored drill shows the
 * new score beside the old one. OpenRouter is answered in the browser; the
 * key never reaches PrepKit.
 */
const m = JSON.parse(readFileSync("messages/en.json", "utf8")).prepkit;
const REPLY = "Which limits would you set per client?";
const WEAK = "I would cap requests per client, not sure about bursts.";
const DRILL_ANSWER =
  "Per client I would allow 100 requests a minute with a burst of 20, and accept that a noisy client waits.";

async function questionSlug(): Promise<string> {
  expect(databaseUrl, "DATABASE_URL is required").toBeTruthy();
  const sql = postgres(databaseUrl as string, { max: 1, prepare: false });
  try {
    const [row] = await sql<{ slug: string }[]>`
      select slug from prepkit_original_questions
      where status = 'approved' and kind = 'system_design'
      order by slug limit 1`;
    expect(row, "an approved system design question").toBeTruthy();
    return row!.slug;
  } finally {
    await sql.end({ timeout: 5 });
  }
}

test.describe("@prepkit-67 weakness loop", () => {
  test("report to drill to rescored drill", async ({ browser, baseURL }) => {
    test.setTimeout(480_000);
    const slug = await questionSlug();
    const context = await browser.newContext({ reducedMotion: "reduce" });
    context.setDefaultNavigationTimeout(120_000);
    context.setDefaultTimeout(60_000);
    const capture = await stubProvider(context, baseURL as string, [
      REPLY,
      "Thanks, that is all for today.",
    ]);
    await seedMember(context);
    const key = syntheticKey();
    const page = await context.newPage();

    // A practice interview with a weak answer.
    await page.goto(
      `/en/member/interviews?mode=system_design&question=${slug}`,
    );
    await page.locator("[data-practice-setup]").first().waitFor();
    await page
      .getByRole("button", { name: m.practice.setupFlow.next.question })
      .click();
    await page
      .getByRole("button", { name: m.practice.setupFlow.next.settings })
      .click();
    await enterKey(page, key);
    await page.getByRole("button", { name: m.practice.key.test }).click();
    await expect(page.locator("[data-practice-key-outcome]")).toHaveText(
      m.practice.key.outcomes.success,
    );
    await page
      .getByRole("button", { name: m.practice.wizard.nextReview })
      .click();
    await page.getByRole("button", { name: m.practice.start }).click();
    const composer = page.getByLabel(m.practice.answer);
    await expect(composer).toBeVisible({ timeout: 60_000 });
    await page.getByRole("button", { name: m.practice.send }).click();
    await expect(page.getByRole("log")).toContainText(REPLY, {
      timeout: 60_000,
    });
    await composer.fill(WEAK);
    await page.getByRole("button", { name: m.practice.send }).click();
    await expect(page.getByRole("log")).toContainText("all for today", {
      timeout: 60_000,
    });
    await page.getByRole("button", { name: m.practice.finish }).click();
    await expect(
      page.getByRole("heading", { name: m.practice.report }),
    ).toBeVisible({ timeout: 60_000 });

    // The dashboard counts the drill the report made.
    await page.goto("/en/member");
    await expect(page.locator("#pk-value-due")).toBeVisible();
    await expect(page.getByText("1 drill is due")).toBeVisible();
    await page
      .getByRole("link", { name: m.member.valueBlocks.due.open })
      .click();
    await page.waitForURL(/\/en\/member\/drills$/, { waitUntil: "commit" });
    await expect(page.locator("[data-drills-due-count]")).toHaveText(
      "1 drill is due today. About 5 minutes in all.",
    );
    await page
      .getByRole("region", { name: m.drills.due.heading })
      .getByRole("link", { name: m.drills.card.start })
      .click();

    // The drill: the question, the member's own quote, the tips.
    await page.locator("[data-drill-page]").waitFor({ timeout: 120_000 });
    await expect(page.getByText(REPLY)).toBeVisible();
    // The stubbed report quotes the start of the weak answer.
    await expect(page.locator("blockquote").first()).toContainText(
      "I would cap requests",
    );
    await expect(
      page.getByText(/this answer scored 2 of 4 on Trade-off reasoning/),
    ).toBeVisible();
    await page
      .getByRole("textbox", { name: m.drills.screen.answer })
      .fill(DRILL_ANSWER);
    await enterKey(page, key);
    const grade = page.getByRole("button", { name: m.drills.screen.grade });
    await expect(grade).toBeEnabled({ timeout: 120_000 });
    await grade.click();
    await expect(page.locator("[data-drill-result]")).toBeVisible({
      timeout: 60_000,
    });
    await expect(page.locator("[data-drill-score]")).toHaveText("3 of 4");
    await expect(page.getByText("Before: 2 of 4")).toBeVisible();
    await expect(page.getByText(/This drill comes back on/)).toBeVisible();

    // Done today: nothing more is due, and the profile shows both scores.
    await page.goto("/en/member/drills");
    await expect(page.locator("[data-drills-due-count]")).toHaveText(
      m.drills.due.count.match(/=0 \{([^}]+)\}/)[1],
    );
    await page.goto("/en/member/interviews/history");
    await expect(
      page.locator('[data-profile-dimension="tradeoffs"]'),
    ).toContainText("Trade-off reasoning: 2, 3");

    // The key never reached PrepKit; the provider received it.
    for (const item of capture.origin) expect(item.body).not.toContain(key);
    expect(
      capture.provider.some((call) => call.kind === "untrustedQuestion"),
    ).toBe(true);
    for (const call of capture.provider)
      expect(call.authorization).toBe(`Bearer ${key}`);
    await context.close();
  });
});
