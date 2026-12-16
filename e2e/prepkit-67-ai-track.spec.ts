import { readFileSync } from "node:fs";

import { expect, test } from "./support/test";

import {
  enterKey,
  seedMember,
  stubProvider,
  syntheticKey,
} from "./support/prompt67";

/**
 * Prompt 67 Phase 3, flow (3): a PrepKit-written AI engineer question opens
 * the interviewer on that question, and the report grades the
 * AI-engineering dimensions as well as the core four. The question must be
 * approved in the database under test (the review batches are imported on
 * the disposable database used for this proof).
 */
const m = JSON.parse(readFileSync("messages/en.json", "utf8")).prepkit;
const SLUG = "ai-eng-context-budget-for-help-chat";
const REPLY = "Which part of the context would you trim first?";

test.describe("@prepkit-67 AI engineer track", () => {
  test("question to practice to report with the extension dimensions", async ({
    browser,
    baseURL,
  }) => {
    test.setTimeout(420_000);
    const context = await browser.newContext({ reducedMotion: "reduce" });
    context.setDefaultNavigationTimeout(120_000);
    context.setDefaultTimeout(60_000);
    const capture = await stubProvider(context, baseURL as string, [
      REPLY,
      "Thanks, that is all for today.",
    ]);
    const page = await context.newPage();

    // Public and free: the question, its level and the graded skills.
    await page.goto(`/en/questions/practice/${SLUG}`);
    await expect(page.locator("[data-oq-level]")).toContainText(
      "Level: junior",
    );
    await expect(page.locator("[data-oq-level]")).toContainText(
      m.interview.rubric.cost_latency,
    );
    const cta = page.getByRole("link", {
      name: m.originalQuestions.detail.practiceCta,
    });
    await expect(cta).toHaveAttribute(
      "href",
      `/en/member/interviews?mode=genai&question=${SLUG}`,
    );

    // A Free member practises it on the existing allowance.
    await seedMember(context);
    await page.goto(`/en/member/interviews?mode=genai&question=${SLUG}`);
    await page.locator("[data-practice-setup]").first().waitFor();
    await page
      .getByRole("button", { name: m.practice.setupFlow.next.question })
      .click();
    await page
      .getByRole("button", { name: m.practice.setupFlow.next.settings })
      .click();
    const key = syntheticKey();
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
    await composer.fill(
      "I would drop the oldest turns first and keep a short summary, because the cost grows with every turn.",
    );
    await page.getByRole("button", { name: m.practice.send }).click();
    await expect(page.getByRole("log")).toContainText("all for today", {
      timeout: 60_000,
    });
    await page.getByRole("button", { name: m.practice.finish }).click();
    await expect(
      page.getByRole("heading", { name: m.practice.report }),
    ).toBeVisible({ timeout: 60_000 });

    // The report grades the AI-engineering extension beside the core four.
    const report = page.getByRole("table", {
      name: m.practice.reportTable.caption,
    });
    await expect(report).toContainText(m.interview.rubric.evaluation_thinking);
    await expect(report).toContainText(m.interview.rubric.cost_latency);
    await expect(report).toContainText(m.interview.rubric.correctness);

    for (const item of capture.origin) expect(item.body).not.toContain(key);
    await context.close();
  });
});
