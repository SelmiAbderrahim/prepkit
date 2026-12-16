import { randomUUID } from "node:crypto";

import AxeBuilder from "@axe-core/playwright";
import type { APIResponse, BrowserContext, Page } from "@playwright/test";

import { expect, test } from "./support/test";

/**
 * Prompt 71 P7: "Guide me" and the public help pages.
 * Accounts come from the e2e seed route (a real better-auth session).
 */
const seedSecret = process.env.E2E_SEED_SECRET;

function seed(
  context: BrowserContext,
  email = `p71-guide-${randomUUID().slice(0, 8)}@example.test`,
): Promise<APIResponse> {
  expect(seedSecret, "E2E_SEED_SECRET is required").toBeTruthy();
  return context.request.post("/api/test/seed-session", {
    headers: { "x-e2e-seed-secret": seedSecret as string },
    data: { email },
  });
}

async function blockingAxe(page: Page) {
  const result = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  return result.violations
    .filter((item) => item.impact === "serious" || item.impact === "critical")
    .map((item) => item.id);
}

const launcher = (page: Page) =>
  page.getByRole("button", { name: "Guide me: show a task step by step" });

test.describe("@prepkit-71 guide me", () => {
  test("a member opens the picker, follows a guide and stops it with Escape", async ({
    page,
    context,
  }) => {
    expect((await seed(context)).ok()).toBe(true);
    await page.goto("/en/member");
    await expect(launcher(page)).toBeVisible();
    await launcher(page).click();

    const picker = page.getByRole("dialog", {
      name: "What do you want to do?",
    });
    await expect(picker).toBeVisible();
    expect(await blockingAxe(page)).toEqual([]);
    await picker.getByRole("searchbox", { name: "Search guides" }).fill("find");
    await picker
      .locator('[data-guide-row="find-a-resource"] button')
      .first()
      .click();

    // The guide starts on a public page, so the member page shows the away
    // card first; "Take me there" opens the search page.
    await page
      .locator("[data-guide-card]")
      .getByRole("button", { name: "Take me there" })
      .click();
    await expect(page).toHaveURL(/\/en\/search/);
    const card = page.locator("[data-guide-card]");
    await expect(card).toBeVisible();
    await expect(card).toContainText("Step 1 of 3");
    await expect(page.locator("[data-guide-ring]")).toBeVisible();

    // Escape in the step's own control (the search box) belongs to the page;
    // from the card it stops the guide.
    await card.focus();
    await page.keyboard.press("Escape");
    await expect(page.locator('[data-guide-card="step"]')).toBeHidden();
    await expect(
      page.getByText("Guide stopped: Find a resource"),
    ).toBeVisible();
  });

  test("the deep link starts a guide and leaves the address clean", async ({
    page,
    context,
  }) => {
    expect((await seed(context)).ok()).toBe(true);
    await page.goto("/en/member/privacy?guide=export-or-delete-your-data");
    await expect(page).not.toHaveURL(/guide=/);
    const card = page.locator("[data-guide-card]");
    await expect(card).toContainText("Download your data");
    // The privacy guide stops before the destructive confirm: it never opens the delete dialog.
    await expect(page.getByRole("alertdialog")).toHaveCount(0);
  });

  test("the practice guide stops at the key and never touches it", async ({
    page,
    context,
  }) => {
    expect((await seed(context)).ok()).toBe(true);
    await page.goto("/en/member/interviews?guide=start-a-practice-session");
    const card = page.locator("[data-guide-card]");
    await expect(card).toBeVisible();
    const keyArea = page.locator("[data-guide-hands-off]");
    // Whatever step it shows, focus never lands inside the key area by the guide's hand.
    if ((await keyArea.count()) > 0) {
      const focusedInside = await keyArea
        .first()
        .evaluate((element) => element.contains(document.activeElement));
      expect(focusedInside).toBe(false);
    }
  });

  test("Settings hides the launcher and the choice persists", async ({
    page,
    context,
  }) => {
    expect((await seed(context)).ok()).toBe(true);
    await page.goto("/en/member/settings");
    const toggle = page.getByRole("checkbox", {
      name: "Show the Guide me button",
    });
    await expect(toggle).toBeChecked();
    await toggle.click();
    await expect(launcher(page)).toHaveCount(0);
    await page.reload();
    await expect(
      page.getByRole("checkbox", { name: "Show the Guide me button" }),
    ).not.toBeChecked();
    await expect(launcher(page)).toHaveCount(0);
    // Guides stay reachable from the command palette.
    await page.keyboard.press("Control+k");
    await expect(page.getByText("Guides", { exact: true })).toBeVisible();
  });

  test("Arabic draws the card right to left", async ({ page, context }) => {
    expect((await seed(context)).ok()).toBe(true);
    // A public-page guide starts from a member page (the help pages link to
    // /member?guide=<id>): the away card, then the search page itself.
    await page.goto("/ar/member?guide=find-a-resource");
    const card = page.locator("[data-guide-card]");
    await expect(card).toBeVisible();
    await expect(card).toHaveAttribute("dir", "rtl");
    await card.getByRole("button", { name: "خذني إلى هناك" }).click();
    await expect(page).toHaveURL(/\/ar\/search/);
    await expect(card).toBeVisible();
    await expect(card).toHaveAttribute("dir", "rtl");
  });
});

test.describe("@prepkit-71 help pages", () => {
  test("the index and a topic render on the server with structured data", async ({
    page,
    request,
  }) => {
    const html = await (await request.get("/en/help")).text();
    expect(html).toContain("<h1");
    expect(html).toContain("Find a resource");
    expect(html).toContain('"@type":"BreadcrumbList"');

    await page.goto("/en/help/save-a-resource");
    await expect(
      page.getByRole("heading", { level: 1, name: "Save a resource" }),
    ).toBeVisible();
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      "href",
      /\/en\/help\/save-a-resource$/,
    );
    await expect(page.locator('link[hreflang="ar"]')).toHaveCount(1);
    await expect(page.locator("img")).toHaveCount(
      await page.locator("header img, footer img").count(),
    );
    expect(await blockingAxe(page)).toEqual([]);
  });

  test("an unknown topic is a 404 and the help index is in the sitemap", async ({
    request,
  }) => {
    expect((await request.get("/en/help/not-a-topic")).status()).toBe(404);
    const index = await (await request.get("/sitemap.xml")).text();
    const shards = [...index.matchAll(/<loc>([^<]+)<\/loc>/g)].map(
      (match) => new URL(match[1] ?? "").pathname,
    );
    let found = false;
    for (const shard of shards) {
      const body = await (await request.get(shard)).text();
      if (body.includes("/en/help/find-a-resource")) found = true;
    }
    expect(found).toBe(true);
  });
});
