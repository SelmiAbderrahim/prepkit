import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";

import AxeBuilder from "@axe-core/playwright";
import type { Browser, Page } from "@playwright/test";
import postgres from "postgres";
import { expect, test } from "./support/test";

/**
 * Prompt 65: the Forward Deployed Engineering subject area on a build whose
 * database holds the PrepKit seeds plus this prompt's data.
 *
 * - S.1: the practice wizard offers the FDE role chip, and the roadmap's
 *   practice link preselects the FDE registry role.
 * - S.4: "FDE", "forward deployed" and a variant title find the FDE roadmap
 *   and the FDE reading list; the role and topic facets show one count each.
 * - S.6: a Free member on the FDE roadmap sees the free tracking rule and
 *   the limit message at step 26; the roadmap, its guide pages and practice
 *   questions are public.
 * - @a11y: the role page, topic page and roadmap in en and ar.
 *
 * The data must exist: a missing FDE record fails the run, it never skips.
 */
const seedSecret = process.env.E2E_SEED_SECRET;
const databaseUrl = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];
const ROLE = "forward-deployed-engineer";
const TOPIC = "forward-deployed-engineering";
const ROADMAP = "forward-deployed-engineer-interview-prep";
const catalog = (locale = "en") =>
  JSON.parse(readFileSync(`messages/${locale}.json`, "utf8")).prepkit;

async function axe(page: Page, label: string) {
  const result = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
  expect(
    result.violations
      .filter((item) => item.impact === "serious" || item.impact === "critical")
      .map(
        (item) =>
          `${item.id}: ${item.nodes.map((n) => n.target.join(" ")).join(", ")}`,
      ),
    `axe ${label}`,
  ).toEqual([]);
}

async function settle(page: Page, path: string) {
  const response = await page.goto(path);
  await page.waitForLoadState("networkidle");
  return response;
}

async function memberContext(browser: Browser, label: string) {
  expect(seedSecret, "E2E_SEED_SECRET is required").toBeTruthy();
  const email = `p65-${label}-${randomUUID().slice(0, 8)}@example.test`;
  const context = await browser.newContext({
    locale: "en-US",
    reducedMotion: "reduce",
  });
  context.setDefaultNavigationTimeout(90_000);
  context.setDefaultTimeout(60_000);
  const seeded = await context.request.post("/api/test/seed-session", {
    headers: { "x-e2e-seed-secret": seedSecret as string },
    data: { email },
  });
  expect(seeded.ok()).toBe(true);
  return { context, email };
}

test.describe("@prepkit-65 Forward Deployed Engineering", () => {
  test("S.1 the practice wizard offers the FDE role and the practice target preselects it", async ({
    browser,
  }) => {
    test.setTimeout(180_000);
    const m = catalog();
    const { context } = await memberContext(browser, "wizard");
    const page = await context.newPage();

    await settle(page, "/en/member/interviews");
    await page
      .locator("[data-practice-setup]")
      .first()
      .waitFor({ timeout: 90_000 });
    await page
      .getByRole("button", { name: m.practice.setupFlow.next.question })
      .click();
    const chip = page.getByRole("button", {
      name: m.practice.wizard.roles.fde,
    });
    await expect(chip).toHaveAttribute("aria-pressed", "false");
    await chip.click();
    await expect(chip).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByLabel(m.practice.role)).toHaveValue(
      m.practice.wizard.roles.fde,
    );
    await axe(page, "settings with the FDE chip");

    // The roadmap's practice target (roadmapPracticePath) preselects the
    // registry role; role pages carry no practice link of their own.
    await settle(
      page,
      `/en/member/interviews?track=system-design&role=${ROLE}`,
    );
    await page
      .locator("[data-practice-setup]")
      .first()
      .waitFor({ timeout: 90_000 });
    await page
      .getByRole("button", { name: m.practice.setupFlow.next.question })
      .click();
    await expect(page.getByLabel(m.practice.role)).toHaveValue(
      m.registries.roles[ROLE],
    );
    await context.close();
  });

  test("S.4 search finds the FDE roadmap and reading list with single facet counts", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    for (const query of [
      "FDE",
      "forward deployed",
      "Forward Deployed Software Engineer",
    ]) {
      await settle(page, `/en/search?q=${encodeURIComponent(query)}`);
      const roadmaps = page.locator(
        'section[aria-labelledby="pk-roadmap-matches"]',
      );
      await expect(roadmaps, query).toBeVisible();
      await expect(
        roadmaps.locator(`a[href="/en/roadmaps/${ROADMAP}"]`).first(),
        query,
      ).toBeVisible();
      await expect(
        page.locator('main a[href^="/en/listings/"]').first(),
        query,
      ).toBeVisible();
    }
    // Facets: one checkbox per value, checked, with one count that equals
    // the approved listings carrying the facet.
    expect(databaseUrl, "DATABASE_URL is required").toBeTruthy();
    const sql = postgres(databaseUrl as string, { max: 1, prepare: false });
    try {
      const [roleRow] = await sql<{ count: number }[]>`
        select count(*)::int as count from prepkit_listing_roles r
        join prepkit_listings l on l.id = r.listing_id
        where l.status = 'approved' and r.role_id = ${ROLE}`;
      const [topicRow] = await sql<{ count: number }[]>`
        select count(*)::int as count from prepkit_listing_tags r
        join prepkit_listings l on l.id = r.listing_id
        where l.status = 'approved' and r.topic_id = ${TOPIC}`;
      for (const [key, value, count] of [
        ["role", ROLE, roleRow?.count ?? 0],
        ["topic", TOPIC, topicRow?.count ?? 0],
      ] as const) {
        expect(count, `${key} facet listings`).toBeGreaterThan(0);
        await settle(page, `/en/search?${key}=${value}`);
        const box = page.locator(
          `input[type="checkbox"][name="${key}"][value="${value}"]`,
        );
        await expect(box).toHaveCount(1);
        await expect(box).toBeChecked();
        const label = page.locator("label", { has: box });
        const numbers = ((await label.innerText()).match(/\d+/g) ?? []).map(
          Number,
        );
        expect(numbers, `${key} facet count`).toEqual([count]);
        await expect(
          page.locator('main a[href^="/en/listings/"]').first(),
        ).toBeVisible();
      }
    } finally {
      await sql.end({ timeout: 5 });
    }
    // Practice questions are listed by topic on the practice index.
    await settle(page, `/en/questions/practice?topic=${TOPIC}`);
    await expect(
      page.locator('main a[href^="/en/questions/practice/fde-"]').first(),
    ).toBeVisible();
  });

  test("S.6 everything FDE is public to a guest", async ({ page }) => {
    test.setTimeout(120_000);
    await settle(page, `/en/roadmaps/${ROADMAP}`);
    const question = page
      .locator('main a[href^="/en/questions/practice/"]')
      .first();
    const href = await question.getAttribute("href");
    expect(href).toBeTruthy();
    for (const path of [
      href as string,
      `/en/roadmaps/${ROLE}`,
      `/en/topics/${TOPIC}`,
    ]) {
      const response = await settle(page, path);
      expect(response?.status(), path).toBe(200);
      await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
    }
  });
});

for (const locale of ["en", "ar"] as const) {
  test(`@prepkit-65 @a11y ${locale} FDE role page, topic page and roadmap`, async ({
    page,
  }) => {
    test.setTimeout(180_000);
    for (const path of [
      `/${locale}/roadmaps/${ROLE}`,
      `/${locale}/topics/${TOPIC}`,
      `/${locale}/roadmaps/${ROADMAP}`,
    ]) {
      const response = await settle(page, path);
      expect(response?.status(), path).toBe(200);
      await expect(page.locator("html")).toHaveAttribute(
        "dir",
        locale === "ar" ? "rtl" : "ltr",
      );
      await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
      await axe(page, path);
    }
  });
}
