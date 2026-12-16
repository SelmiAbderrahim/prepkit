import { randomUUID } from "node:crypto";

import AxeBuilder from "@axe-core/playwright";
import type { BrowserContext, Page } from "@playwright/test";
import postgres from "postgres";
import { allowConsoleError, expect, test } from "./support/test";

import {
  expectDone,
  expectMarkReady,
  markButton,
  openStep,
  pressMark,
  stepHeader,
} from "./support/roadmap-timeline";

/**
 * Prompt 66 Phase 8: every state of the guided roadmap timeline on the
 * backend role page, in light and dark, on each browser project (1440px
 * desktop and the 390px iPhone 15 project). Each state is asserted and
 * captured as a reviewed visual baseline.
 *
 * Needs a build with the PrepKit seeds, `E2E_ENABLED=true`, the same
 * `E2E_SEED_SECRET` as the server and `TEST_DATABASE_URL` (or
 * `DATABASE_URL`) for that database. Members are created through the
 * test-only seed route; progress rows are written as the server stores
 * them. Nothing here touches a production system.
 */
const seedSecret = process.env.E2E_SEED_SECRET;
const databaseUrl = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
const BACKEND = "/en/roadmaps/backend";
const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const SHOT = {
  animations: "disabled",
  caret: "hide",
  maxDiffPixelRatio: 0.01,
  timeout: 20_000,
} as const;
const STEP_SQL = `(n.parent_id is not null and not exists (
  select 1 from prepkit_roadmap_nodes c where c.parent_id = n.id))`;

async function seedMember(
  context: BrowserContext,
  db: postgres.Sql,
  label: string,
) {
  expect(seedSecret, "E2E_SEED_SECRET is required").toBeTruthy();
  const email = `p66-${label}-${randomUUID().slice(0, 8)}@example.test`;
  const response = await context.request.post("/api/test/seed-session", {
    headers: { "x-e2e-seed-secret": seedSecret as string },
    data: { email },
  });
  expect(response.ok()).toBe(true);
  // The session cookie is what matters; the id comes from the database
  // (the route's JSON body is occasionally empty under load).
  const [user] = await db<{ id: string }[]>`
    select id from users where email = ${email}`;
  expect(user, `seeded ${email}`).toBeTruthy();
  return user?.id as string;
}

/** Leaf step ids of a roadmap in page order. */
async function steps(db: postgres.Sql, slug: string) {
  const [roadmap] = await db<{ id: string }[]>`
    select id from prepkit_roadmaps where slug = ${slug}`;
  expect(roadmap, `roadmap ${slug}`).toBeTruthy();
  const rows = await db.unsafe<{ id: string }[]>(
    `with recursive tree as (
       select n.id, n.parent_id, array[n.position] as path
       from prepkit_roadmap_nodes n
       where n.roadmap_id = $1 and n.parent_id is null
       union all
       select n.id, n.parent_id, tree.path || n.position
       from prepkit_roadmap_nodes n join tree on n.parent_id = tree.id)
     select t.id from tree t join prepkit_roadmap_nodes n on n.id = t.id
     where ${STEP_SQL} order by t.path`,
    [roadmap?.id as string],
  );
  return { roadmapId: roadmap?.id as string, ids: rows.map((row) => row.id) };
}

async function progress(
  db: postgres.Sql,
  userId: string,
  roadmapId: string,
  ids: string[],
) {
  await db`insert into prepkit_roadmap_progress
    (user_id, roadmap_id, completed_node_ids, version)
    values (${userId}, ${roadmapId}, ${ids}::uuid[], 1)`;
}

async function open(page: Page, path = BACKEND) {
  const response = await page.goto(path);
  expect(response?.status()).toBe(200);
  await page.waitForLoadState("networkidle");
  await expect(page.locator("[data-hero-action]")).toBeVisible({
    timeout: 30_000,
  });
  await page.evaluate(() => document.fonts.ready);
}

async function axe(page: Page) {
  const result = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
  expect(
    result.violations.map(
      (item) =>
        `${item.impact} ${item.id}: ${item.nodes.map((n) => n.target.join(" ")).join(", ")}`,
    ),
  ).toEqual([]);
}

/** A viewport capture with the step of interest at the top. */
async function shot(page: Page, name: string, at?: string) {
  if (at) {
    await page
      .locator(at)
      .first()
      .evaluate((element) => {
        element.scrollIntoView({ block: "start" });
        window.scrollBy(0, -120);
      });
  } else await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(150);
  await expect(page).toHaveScreenshot(`${name}.png`, SHOT);
}

for (const colorScheme of ["light", "dark"] as const) {
  test.describe(`@a11y prompt 66 roadmap states ${colorScheme}`, () => {
    test.use({ colorScheme });
    test.setTimeout(180_000);
    let db: postgres.Sql;
    let backend: { roadmapId: string; ids: string[] };

    test.beforeAll(async () => {
      expect(databaseUrl, "TEST_DATABASE_URL is required").toBeTruthy();
      db = postgres(databaseUrl as string, { max: 2 });
      backend = await steps(db, "backend-interview-prep");
      expect(backend.ids).toHaveLength(10);
    });
    test.afterAll(async () => {
      await db?.end({ timeout: 5 });
    });
    // Phase 8 captures desktop at 1440×900; the mobile project is the
    // iPhone 15 viewport (393px wide).
    test.beforeEach(async ({ page, isMobile }) => {
      if (!isMobile) await page.setViewportSize({ width: 1440, height: 900 });
    });

    test(`8.1 signed-in member with no progress ${colorScheme}`, async ({
      context,
      page,
    }) => {
      await seedMember(context, db, "new");
      await open(page);
      await expect(page.locator('[data-hero-action="start"]')).toContainText(
        "Coding round basics",
      );
      await expect(
        page.getByRole("progressbar", { name: /^0 of 10 steps done/ }),
      ).toBeAttached();
      await expect(stepHeader(page, backend.ids[0] as string)).toHaveAttribute(
        "aria-expanded",
        "true",
      );
      await axe(page);
      await shot(page, `8-1-new-${colorScheme}`);
    });

    test(`8.2 in progress, Continue ${colorScheme}`, async ({
      context,
      page,
    }) => {
      const userId = await seedMember(context, db, "mid");
      await progress(db, userId, backend.roadmapId, backend.ids.slice(0, 3));
      await open(page);
      const go = page.locator('[data-hero-action="continue"]');
      await expect(go).toContainText("Networking");
      for (const id of backend.ids.slice(0, 3)) await expectDone(page, id);
      await expect(stepHeader(page, backend.ids[3] as string)).toHaveAttribute(
        "aria-expanded",
        "true",
      );
      await axe(page);
      await shot(page, `8-2-continue-hero-${colorScheme}`);
      // Keyboard-only: Continue, then mark the step with Enter.
      await go.focus();
      await page.keyboard.press("Enter");
      await expect(stepHeader(page, backend.ids[3] as string)).toBeFocused();
      await shot(
        page,
        `8-2-current-step-${colorScheme}`,
        `[data-timeline-step="${backend.ids[3]}"]`,
      );
      await expectMarkReady(page, backend.ids[3] as string);
      const saved = page.waitForResponse(
        (r) => r.url().includes("roadmaps.setNodeComplete") && r.ok(),
      );
      await markButton(page, backend.ids[3] as string).focus();
      await page.keyboard.press("Enter");
      await saved;
      await expectDone(page, backend.ids[3] as string);
      await expect(page.locator("[data-progress-announcer]")).toHaveText(
        "Networking marked as done. 4 of 10 steps done.",
      );
      await expect(stepHeader(page, backend.ids[4] as string)).toBeFocused();
    });

    test(`8.3 every step done, Review ${colorScheme}`, async ({
      context,
      page,
    }) => {
      const userId = await seedMember(context, db, "all");
      await progress(db, userId, backend.roadmapId, backend.ids);
      await open(page);
      await expect(page.locator('[data-hero-action="review"]')).toBeVisible();
      for (const id of backend.ids) {
        await expectDone(page, id);
        await expect(stepHeader(page, id)).toHaveAttribute(
          "aria-expanded",
          "false",
        );
      }
      await axe(page);
      await shot(page, `8-3-review-${colorScheme}`);
      await shot(
        page,
        `8-3-all-done-path-${colorScheme}`,
        "#roadmap-your-path",
      );
    });

    test(`8.4 guest progress on this device ${colorScheme}`, async ({
      page,
    }) => {
      await open(page);
      await pressMark(page, backend.ids[0] as string);
      await expectDone(page, backend.ids[0] as string);
      await page.reload();
      await page.waitForLoadState("networkidle");
      await expectDone(page, backend.ids[0] as string);
      await expect(page.locator('[data-hero-action="continue"]')).toContainText(
        "API design",
      );
      await axe(page);
      await shot(page, `8-4-guest-${colorScheme}`);
    });

    test(`8.5 expanded, collapsed and Expand all ${colorScheme}`, async ({
      page,
    }) => {
      await open(page);
      await openStep(page, backend.ids[2] as string);
      await shot(
        page,
        `8-5-expanded-${colorScheme}`,
        `[data-timeline-step="${backend.ids[2]}"]`,
      );
      await page.getByRole("button", { name: "Expand all" }).click();
      for (const id of backend.ids)
        await expect(stepHeader(page, id)).toHaveAttribute(
          "aria-expanded",
          "true",
        );
      await axe(page);
      await page.getByRole("button", { name: "Collapse all" }).click();
      await shot(page, `8-5-collapsed-${colorScheme}`, "#roadmap-your-path");
    });

    test(`8.6 mobile step sheet open ${colorScheme} @phone-only`, async ({
      page,
    }) => {
      await open(page);
      await page.locator("#roadmap-your-path").scrollIntoViewIfNeeded();
      await page
        .locator("[data-mobile-progress]")
        .getByRole("button", { name: "Steps" })
        .click();
      const sheet = page.getByRole("dialog", { name: "Steps in this roadmap" });
      await expect(sheet).toBeVisible();
      await expect(sheet.locator("[data-step-link]")).toHaveCount(10);
      // Focus stays inside the sheet.
      for (let n = 0; n < 14; n += 1) await page.keyboard.press("Tab");
      expect(
        await sheet.evaluate((element) =>
          element.contains(document.activeElement),
        ),
      ).toBe(true);
      await axe(page);
      await page.waitForTimeout(300);
      await expect(page).toHaveScreenshot(`8-6-sheet-${colorScheme}.png`, SHOT);
    });

    test(`8.8 progress load failure keeps a neutral layout ${colorScheme}`, async ({
      context,
      page,
    }) => {
      await seedMember(context, db, "fail");
      // The refused progress request below is the subject of this test.
      allowConsoleError(page, /status of 500/, /roadmaps\.progress/);
      await page.route(/\/api\/trpc\/[^?]*roadmaps\.progress/, (route) =>
        route.fulfill({
          status: 500,
          contentType: "application/json",
          body: JSON.stringify([
            {
              error: {
                json: {
                  message: "Internal server error",
                  code: -32603,
                  data: { code: "INTERNAL_SERVER_ERROR", httpStatus: 500 },
                },
              },
            },
          ]),
        }),
      );
      const response = await page.goto(BACKEND);
      expect(response?.status()).toBe(200);
      await expect(
        page
          .getByRole("button", { name: "Try again", exact: true })
          .filter({ visible: true })
          .first(),
      ).toBeVisible({ timeout: 30_000 });
      // The path stays readable with step 1 open from the server.
      await expect(stepHeader(page, backend.ids[0] as string)).toHaveAttribute(
        "aria-expanded",
        "true",
      );
      await shot(page, `8-8-failure-${colorScheme}`, "[data-roadmap-sidebar]");
    });

    test(`/ar member states pass axe ${colorScheme}`, async ({
      context,
      page,
      isMobile,
    }) => {
      // The Phase 8 member states again on /ar (axe only; the Arabic
      // layout baselines are the 8.10 captures).
      const userId = await seedMember(context, db, "ar");
      await progress(db, userId, backend.roadmapId, backend.ids.slice(0, 3));
      await open(page, "/ar/roadmaps/backend");
      await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
      await expect(page.locator('[data-hero-action="continue"]')).toBeVisible();
      await expect(stepHeader(page, backend.ids[3] as string)).toHaveAttribute(
        "aria-expanded",
        "true",
      );
      await axe(page);
      await pressMark(page, backend.ids[3] as string);
      await expectDone(page, backend.ids[3] as string);
      await axe(page);
      await page.locator("button[data-expand-all]").click();
      await expect(stepHeader(page, backend.ids[9] as string)).toHaveAttribute(
        "aria-expanded",
        "true",
      );
      await axe(page);
      if (isMobile) {
        await page.locator("[data-steps-button]").click();
        await expect(page.locator("[data-step-sheet]")).toBeVisible();
        await axe(page);
      }
    });

    test(`8.9 step and legacy deep links on load ${colorScheme}`, async ({
      page,
    }) => {
      await open(page, `${BACKEND}#step-3-databases-and-sql`);
      await expect(stepHeader(page, backend.ids[2] as string)).toHaveAttribute(
        "aria-expanded",
        "true",
      );
      await expect(stepHeader(page, backend.ids[2] as string)).toBeInViewport();
      await page.goto("about:blank");
      await open(page, `${BACKEND}#roadmap-node-${backend.ids[6]}`);
      await expect(stepHeader(page, backend.ids[6] as string)).toHaveAttribute(
        "aria-expanded",
        "true",
      );
      await expect(stepHeader(page, backend.ids[6] as string)).toBeInViewport();
    });

    for (const [label, path] of [
      ["longest", "/en/roadmaps/cloud-data-engineering-roadmap"],
      ["nested", "/en/roadmaps/forward-deployed-engineer"],
      ["share-alike", "/en/roadmaps/software-engineer"],
      ["arabic", "/ar/roadmaps/backend"],
    ] as const) {
      test(`8.10 ${label} fixture ${colorScheme}`, async ({ page }) => {
        await open(page, path);
        await expect(page.locator("h1")).toHaveCount(1);
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth > window.innerWidth,
        );
        expect(overflow).toBe(false);
        if (label === "nested" || label === "longest")
          expect(
            await page.locator("[data-roadmap-group]").count(),
          ).toBeGreaterThan(0);
        if (label === "share-alike")
          await expect(page.locator("#source-and-license")).toBeVisible();
        await axe(page);
        await shot(page, `8-10-${label}-hero-${colorScheme}`);
        await shot(
          page,
          `8-10-${label}-path-${colorScheme}`,
          "#roadmap-your-path",
        );
      });
    }
  });
}
