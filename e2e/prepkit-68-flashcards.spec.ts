import { randomUUID } from "node:crypto";

import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import postgres from "postgres";
import { expect, test } from "./support/test";

/**
 * Prompt 68: flashcards over PrepKit-written practice questions.
 *
 * - F.1 as a guest: finish a filtered deck with the keyboard, reload (the
 *   "Review again" cards lead), sign in through the test-only seed route,
 *   accept the merge, and find the rows in the database. A second member
 *   sees none of them.
 * - F.2 the first card's front is in the HTML without JavaScript.
 * - F.3 /ar renders RTL with an LTR snippet; axe on the front and the
 *   revealed answer (`@a11y`).
 *
 * Needs `E2E_ENABLED=true`, the server's `E2E_SEED_SECRET` and
 * `TEST_DATABASE_URL` (or `DATABASE_URL`) for the same database.
 */
const seedSecret = process.env.E2E_SEED_SECRET;
const databaseUrl = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
const DECK = "/en/questions/practice/flashcards?topic=heaps";
const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];

const current = (page: Page) =>
  page.locator("[data-flashcard]").getAttribute("data-flashcard");

async function serious(page: Page) {
  const result = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
  return result.violations
    .filter((item) => item.impact === "serious" || item.impact === "critical")
    .map((item) => `${item.id}: ${item.nodes.map((n) => n.target).join(", ")}`);
}

test.describe("@prepkit-68 flashcards", () => {
  test.setTimeout(180_000);

  test("F.1 guest deck, reload, sign-in merge and member isolation", async ({
    browser,
  }) => {
    expect(seedSecret, "E2E_SEED_SECRET is required").toBeTruthy();
    expect(databaseUrl, "TEST_DATABASE_URL is required").toBeTruthy();
    const db = postgres(databaseUrl as string, { max: 1 });
    const context = await browser.newContext({ reducedMotion: "reduce" });
    const page = await context.newPage();
    await page.goto(DECK);
    await page.waitForLoadState("networkidle");
    await expect(page.locator("[data-flashcard-deck]")).toHaveAttribute(
      "data-mode",
      "guest",
      { timeout: 30_000 },
    );
    const total = await page
      .locator("[data-flashcard-position]")
      .textContent()
      .then((text) => Number(/of (\d+)/.exec(text ?? "")?.[1]));
    expect(total).toBeGreaterThanOrEqual(2);
    const marked: string[] = [];
    for (let index = 0; index < total; index += 1) {
      const slug = (await current(page)) as string;
      marked.push(slug);
      await page.locator("main h1").click();
      await page.keyboard.press("Enter");
      await expect(page.locator("[data-flashcard-back]")).toBeVisible();
      // Odd cards "Review again", even cards "Got it".
      await page.keyboard.press(index % 2 ? "1" : "2");
    }
    await expect(page.locator("[data-flashcard-summary-counts]")).toHaveText(
      `This session you marked ${Math.floor(total / 2)} ${Math.floor(total / 2) === 1 ? "card" : "cards"} Got it and ${Math.ceil(total / 2)} ${Math.ceil(total / 2) === 1 ? "card" : "cards"} Review again.`,
    );
    // Reload: a card marked "Review again" leads the deck.
    await page.reload();
    await page.waitForLoadState("networkidle");
    await expect.poll(() => current(page), { timeout: 20_000 }).toBe(marked[0]);

    // Sign in (test-only seed route) and accept the offer.
    const email = `p68-flash-${randomUUID().slice(0, 8)}@example.test`;
    const seeded = await context.request.post("/api/test/seed-session", {
      headers: { "x-e2e-seed-secret": seedSecret as string },
      data: { email },
    });
    expect(seeded.ok()).toBe(true);
    await page.reload();
    await page.waitForLoadState("networkidle");
    await page.locator("[data-flashcard-sync-action]").click();
    await expect(page.locator('[data-flashcard-sync="done"]')).toBeVisible({
      timeout: 30_000,
    });
    const [user] = await db<{ id: string }[]>`
      select id from users where email = ${email}`;
    const rows = await db<{ slug: string; status: string }[]>`
      select q.slug, f.status from prepkit_flashcard_progress f
      join prepkit_original_questions q on q.id = f.question_id
      where f.user_id = ${user?.id as string} order by q.slug`;
    expect(rows).toHaveLength(total);
    expect(
      Object.fromEntries(rows.map((row) => [row.slug, row.status])),
    ).toEqual(
      Object.fromEntries(
        marked.map((slug, index) => [slug, index % 2 ? "known" : "review"]),
      ),
    );
    // The browser copy is cleared only after the merge.
    expect(
      await page.evaluate(() => localStorage.getItem("prepkit:flashcards:v1")),
    ).toBeNull();
    await context.close();

    // A second member sees none of those rows.
    const other = await browser.newContext();
    const otherEmail = `p68-flash-b-${randomUUID().slice(0, 8)}@example.test`;
    const second = await other.request.post("/api/test/seed-session", {
      headers: { "x-e2e-seed-secret": seedSecret as string },
      data: { email: otherEmail },
    });
    expect(second.ok()).toBe(true);
    const otherPage = await other.newPage();
    await otherPage.goto(DECK);
    await otherPage.waitForLoadState("networkidle");
    await expect(otherPage.locator("[data-flashcard-deck]")).toHaveAttribute(
      "data-mode",
      "member",
      { timeout: 30_000 },
    );
    await expect(otherPage.locator("[data-flashcard-stored]")).toHaveCount(0);
    await expect(otherPage.locator("[data-flashcard-sync]")).toHaveCount(0);
    const [otherUser] = await db<{ id: string }[]>`
      select id from users where email = ${otherEmail}`;
    const otherRows = await db`
      select 1 from prepkit_flashcard_progress
      where user_id = ${otherUser?.id as string}`;
    expect(otherRows).toHaveLength(0);
    await other.close();
    await db.end();
  });

  test("F.2 the first card is in the HTML without JavaScript", async ({
    browser,
  }) => {
    const context = await browser.newContext({ javaScriptEnabled: false });
    const page = await context.newPage();
    const response = await page.goto("/en/questions/practice/flashcards");
    expect(response?.status()).toBe(200);
    await expect(page.locator("h1")).toHaveText("Practice question flashcards");
    await expect(page.locator("[data-flashcard] h3")).toBeVisible();
    await expect(page.locator("[data-flashcard-prompt]")).toBeVisible();
    await context.close();
  });

  test("F.3 @a11y Arabic, LTR snippets and axe front and back", async ({
    page,
  }) => {
    await page.goto("/ar/questions/practice/flashcards?language=python");
    await page.waitForLoadState("networkidle");
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    const snippet = page.locator("[data-flashcard-snippet]").first();
    if (await snippet.count())
      await expect(snippet).toHaveAttribute("dir", "ltr");
    expect(await serious(page)).toEqual([]);
    await page.locator("[data-flashcard-flip]").click();
    await expect(page.locator("[data-flashcard-back]")).toBeVisible();
    expect(await serious(page)).toEqual([]);
    await page.goto("/en/questions/practice/flashcards");
    expect(await serious(page)).toEqual([]);
  });
});
