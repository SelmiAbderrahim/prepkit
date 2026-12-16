import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";

import AxeBuilder from "@axe-core/playwright";
import {
  type Browser,
  type BrowserContext,
  type Page,
  devices,
} from "@playwright/test";
import postgres from "postgres";
import { expect, test } from "./support/test";

import {
  isCancelledFetchPageError,
  isCancelledPrefetchConsole,
  isCancelledRequest,
  isUnloadNoise,
  trackUnload,
} from "./support/diagnostics";

/**
 * Prompt 61, Phase 3 browser gates (P3.14) on the fixture runtime. The
 * card-height measurement (P3.3) needs the catalog corpus and lives in
 * `prepkit-61-phase3-catalog.spec.ts`.
 *
 * - search -> multi-value filters (OR within, AND across) -> sort -> numbered
 *   page -> back/forward -> stale revision restart -> Save -> Overview/Saved
 * - zero-result "Did you mean" suggestions
 * - malformed page, revision, cursor and facet values fail closed
 * - listing detail: seven-character hash, "Practice this topic", "Add to a
 *   roadmap" (member-owned, shown on the roadmap) and removal
 *
 * Every listing a case creates is synthetic, approved directly in the
 * disposable database and named with a per-run token.
 */

type Locale = "en" | "ar";
type Catalog = Record<string, any>;

const seedSecret = process.env.E2E_SEED_SECRET;
const databaseUrl = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];

function catalog(locale: Locale): Catalog {
  return JSON.parse(readFileSync(`messages/${locale}.json`, "utf8")).prepkit;
}

function projectDevice(name: string) {
  if (name === "mobile") return devices["iPhone 15"];
  return name === "webkit"
    ? devices["Desktop Safari"]
    : devices["Desktop Chrome"];
}

function clientHeaders(seedText: string) {
  let hash = 0;
  for (const char of seedText) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  const address = `198.51.100.${10 + (hash % 240)}`;
  return { "x-real-ip": address, "x-forwarded-for": address };
}

function sql() {
  expect(databaseUrl, "TEST_DATABASE_URL or DATABASE_URL").toBeTruthy();
  return postgres(databaseUrl as string, { max: 1, prepare: false });
}

function watch(page: Page) {
  const errors: string[] = [];
  trackUnload(page);
  page.on("console", (message) => {
    if (message.type() !== "error") return;
    const text = message.text();
    if (isCancelledPrefetchConsole(text) || isUnloadNoise(page, text)) return;
    errors.push(`console: ${text}`);
  });
  page.on("pageerror", (error) => {
    if (isCancelledFetchPageError(error.message)) return;
    if (isUnloadNoise(page, error.message)) return;
    errors.push(`page: ${error.message}`);
  });
  page.on("requestfailed", (request) => {
    const failure = request.failure()?.errorText ?? "failed";
    if (isCancelledRequest(failure)) return;
    errors.push(`request: ${request.url()} ${failure}`);
  });
  page.on("response", (response) => {
    if (response.status() >= 400)
      errors.push(`response: ${response.status()} ${response.url()}`);
  });
  return errors;
}

async function axe(page: Page, label: string) {
  const result = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
  const blocking = result.violations
    .filter((item) => item.impact === "serious" || item.impact === "critical")
    .map((item) => ({
      id: item.id,
      nodes: item.nodes.slice(0, 5).map((node) => node.target.join(" ")),
    }));
  expect(blocking, `axe ${label}`).toEqual([]);
}

async function newContext(
  browser: Browser,
  project: string,
  locale: Locale,
  label: string,
  baseURL?: string,
) {
  const context = await browser.newContext({
    ...projectDevice(project),
    ...(baseURL ? { baseURL } : {}),
    locale: locale === "ar" ? "ar-SA" : "en-US",
    reducedMotion: "reduce",
    extraHTTPHeaders: clientHeaders(`p61-p3-${project}-${locale}-${label}`),
  });
  context.setDefaultNavigationTimeout(60_000);
  context.setDefaultTimeout(30_000);
  return context;
}

async function seed(context: BrowserContext, label: string): Promise<string> {
  expect(seedSecret, "E2E_SEED_SECRET is required").toBeTruthy();
  const response = await context.request.post("/api/test/seed-session", {
    headers: { "x-e2e-seed-secret": seedSecret as string },
    data: {
      email: `p61-p3-${label}-${randomUUID().slice(0, 8)}@example.test`,
    },
  });
  expect(response.ok()).toBe(true);
  return ((await response.json()) as { user: { id: string } }).user.id;
}

/**
 * 30 approved listings named with `token`: 10 books (graphs) and 20
 * resources (arrays), with mixed difficulty and price.
 */
async function seedListings(db: postgres.Sql, token: string) {
  const attribution = {
    sourceUrl: "https://example.invalid/p61-p3-source",
    party: "P61 Synthetic Publisher",
    notice: "Synthetic test notice.",
    licenseSnapshotHash: null,
    acquisitionMethod: "manual",
    contentHash: null,
    modificationNote: "Created for the prompt 61 phase 3 browser gate.",
    section: "directory",
  };
  const difficulties = ["easy", "medium", "hard", "unknown"];
  const prices = ["free", "freemium", "paid", "unknown"];
  for (let n = 0; n < 30; n += 1) {
    const book = n < 10;
    const slug = `${token}-${String(n).padStart(2, "0")}`;
    await db`insert into prepkit_listings
      (slug, title, description, url, type, difficulty, price_model, status,
       source_repo, license, content_mode, attribution)
      values (${slug}, ${`${token} practice set ${n}`},
        ${"Synthetic description for a browser gate."},
        ${`https://example.invalid/${slug}`}, ${book ? "book" : "resource"},
        ${difficulties[n % 4] ?? "unknown"}, ${prices[n % 4] ?? "unknown"}, 'pending',
        'tech-interview-handbook', 'mit', 'original', ${db.json(attribution)})`;
    await db`insert into prepkit_listing_tags (listing_id, topic_id)
      select id, ${book ? "graphs" : "arrays"} from prepkit_listings where slug = ${slug}`;
    await db`insert into prepkit_listing_categories (listing_id, category_id)
      select id, 'algorithms' from prepkit_listings where slug = ${slug}`;
  }
  await db`update prepkit_listings set status = 'approved' where slug like ${`${token}-%`}`;
}

async function settled(page: Page) {
  await page.waitForLoadState("networkidle");
}

// ── 1. search -> filters -> sort -> page -> save -> Overview ────────────────

for (const locale of ["en", "ar"] as const) {
  test(`@prepkit-61-p3 ${locale} search, multi-value filters, sort, numbered pages, stale restart, save and Overview`, async ({
    browser,
  }, testInfo) => {
    test.setTimeout(240_000);
    const m = catalog(locale);
    const db = sql();
    const token = `p61p3${randomUUID().slice(0, 6)}`;
    const context = await newContext(
      browser,
      testInfo.project.name,
      locale,
      "flow",
    );
    try {
      await seedListings(db, token);
      await seed(context, "flow");
      const page = await context.newPage();
      const errors = watch(page);
      await page.goto(`/${locale}/search?q=${token}`);
      await settled(page);
      const range = page.locator("[data-pk-result-range]");
      await expect(range).toContainText("30");
      await expect(page.locator("[data-pk-listing-card]")).toHaveCount(20);
      await axe(page, `${locale} search results`);

      // A facet box toggles through the form; focus returns to it.
      const rail =
        testInfo.project.name === "mobile"
          ? (() => page.getByRole("dialog"))()
          : page.locator("aside");
      if (testInfo.project.name === "mobile")
        await page
          .locator("main button")
          .filter({ has: page.locator("svg.lucide-sliders-horizontal") })
          .click();
      const book = rail.getByRole("checkbox", {
        name: new RegExp(m.registries.listingTypes.book),
      });
      await book.check();
      await page.waitForURL(/type=book/);
      await settled(page);
      await expect(range).toContainText("10");
      if (testInfo.project.name !== "mobile")
        await expect(
          page.locator("aside").getByRole("checkbox", {
            name: new RegExp(m.registries.listingTypes.book),
          }),
        ).toBeFocused();
      // OR within a facet: books and resources.
      if (testInfo.project.name === "mobile")
        await page
          .locator("main button")
          .filter({ has: page.locator("svg.lucide-sliders-horizontal") })
          .click();
      const rail2 =
        testInfo.project.name === "mobile"
          ? page.getByRole("dialog")
          : page.locator("aside");
      // Self-excluding counts keep "Resource" offered while books are on.
      await rail2
        .getByRole("checkbox", {
          name: new RegExp(m.registries.listingTypes.resource),
        })
        .check();
      await page.waitForURL(/type=book&type=resource|type=resource&type=book/);
      await settled(page);
      await expect(range).toContainText("30");
      // AND across facets: resources + books on "graphs" leaves the books.
      await page.goto(
        `/${locale}/search?q=${token}&type=book&type=resource&topic=graphs`,
      );
      await settled(page);
      await expect(range).toContainText("10");
      const chips = page.getByRole("list", { name: m.ui.filters.active });
      await expect(chips.getByRole("link")).toHaveCount(3);

      // Sort: easiest first, unknown difficulty last.
      await page.goto(`/${locale}/search?q=${token}`);
      await settled(page);
      await page
        .getByRole("combobox", { name: m.search.sortLabel })
        .selectOption("difficulty_asc");
      await page.waitForURL(/sort=difficulty_asc/);
      await settled(page);
      await expect(
        page.locator("[data-pk-listing-card]").first(),
      ).toContainText(m.registries.difficultyLevels.easy);

      // Numbered pages bound to the revision; back and forward are exact.
      const pages = page.getByRole("navigation", {
        name: m.search.paginationLabel,
      });
      // Other workers write listings in parallel; a revision change between
      // rendering page 1 and opening page 2 is the stale path, which must
      // restart cleanly. Retry until one pass sees a stable revision.
      let secondHref = "";
      for (let attempt = 0; attempt < 4; attempt += 1) {
        const second = pages.getByRole("link", {
          name: m.search.pageLabel.replace("{page}", "2"),
        });
        secondHref = (await second.getAttribute("href")) ?? "";
        expect(secondHref).toMatch(/page=2/);
        expect(secondHref).toMatch(/rev=\d+/);
        await second.click();
        await page.waitForURL(/page=2/);
        await settled(page);
        if (await page.locator("[data-pk-listing-card]").count()) break;
        await expect(page.getByText(m.search.staleTitle)).toBeVisible();
        await page.getByRole("link", { name: m.search.restart }).click();
        await settled(page);
      }
      await expect(page.locator("[data-pk-listing-card]")).toHaveCount(10);
      await expect(pages.locator('a[aria-current="page"]')).toHaveAttribute(
        "href",
        secondHref,
      );
      await page.goBack();
      await page.waitForURL((url) => !url.search.includes("page=2"));
      await settled(page);
      await expect(page.locator("[data-pk-listing-card]")).toHaveCount(20);
      await page.goForward();
      await page.waitForURL(/page=2/);
      await settled(page);

      // A catalog change makes the old page link stale: restart, same sort.
      await db`update prepkit_listings set title = title || ' (updated)'
        where slug = ${`${token}-00`}`;
      await page.goto(secondHref);
      await settled(page);
      await expect(page.getByText(m.search.staleTitle)).toBeVisible();
      const restart = page.getByRole("link", { name: m.search.restart });
      expect(await restart.getAttribute("href")).toContain(
        "sort=difficulty_asc",
      );
      expect(await restart.getAttribute("href")).not.toContain("page=");
      await restart.click();
      await settled(page);
      await expect(range).toContainText("30");

      // Save from a card, then find it on Overview and Saved.
      const card = page.locator("[data-pk-listing-card]").first();
      const title = (
        (await card.getByRole("heading").textContent()) ?? ""
      ).trim();
      const save = card.locator("button[aria-pressed]");
      await expect(save).toBeEnabled();
      // The pressed state is optimistic; wait for the server before leaving.
      const persisted = page.waitForResponse(
        (r) => r.url().includes("roadmaps.toggleFavorite") && r.ok(),
      );
      await save.click();
      await persisted;
      await expect(save).toHaveAttribute("aria-pressed", "true");
      await page.goto(`/${locale}/member/saved`);
      await settled(page);
      await expect(page.locator("main")).toContainText(
        title.replace(/\s+\S*$/, "").slice(0, 20),
      );
      await page.goto(`/${locale}/member`);
      await settled(page);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      expect(errors).toEqual([]);
    } finally {
      await db`delete from prepkit_listing_tags where listing_id in (select id from prepkit_listings where slug like ${`${token}-%`})`;
      await db`delete from prepkit_listing_categories where listing_id in (select id from prepkit_listings where slug like ${`${token}-%`})`;
      await db`update prepkit_listings set status = 'retired' where slug like ${`${token}-%`}`;
      await db.end({ timeout: 5 });
      await context.close();
    }
  });
}

// ── 2. zero results, Did you mean ───────────────────────

test("@prepkit-61-p3 en zero results suggest a curated spelling", async ({
  browser,
}, testInfo) => {
  const m = catalog("en");
  const context = await newContext(
    browser,
    testInfo.project.name,
    "en",
    "zero",
  );
  try {
    const page = await context.newPage();
    const errors = watch(page);
    const typed = "dynamc programing zqx";
    await page.goto(`/en/search?q=${encodeURIComponent(typed)}`);
    await settled(page);
    await expect(page.getByRole("heading", { level: 1 })).toContainText(typed);
    await expect(page.locator("[data-pk-result-range]")).toHaveText(
      m.search.resultCount.match(/=0 \{([^}]*)\}/)?.[1] ?? "",
    );
    // A close curated spelling is offered for a shorter query.
    await page.goto("/en/search?q=binary%20serch");
    await settled(page);
    const hint = page.locator("[data-pk-did-you-mean] a");
    await expect(hint).toHaveText("binary search");
    await hint.click();
    await page.waitForURL(/q=binary\+search/);
    await axe(page, "en did-you-mean");
    expect(errors).toEqual([]);
  } finally {
    await context.close();
  }
});

// ── 3. malformed URL state fails closed ─────────────────────────────────────

test("@prepkit-61-p3 en malformed pages, revisions, cursors and facet values fail closed", async ({
  browser,
}, testInfo) => {
  const context = await newContext(
    browser,
    testInfo.project.name,
    "en",
    "malformed",
  );
  try {
    const page = await context.newPage();
    for (const query of [
      "page=abc&rev=1%3Bdrop",
      "page=999999",
      "cursor=not-a-real-cursor",
      "type=book&type=not-a-type&topic=%3Cscript%3E",
      "sort=popular&page=2&cursor=x",
    ]) {
      const response = await page.goto(`/en/search?${query}`);
      expect(response?.status(), query).toBe(200);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      expect(await page.content()).not.toContain("<script>alert");
    }
    // Unknown values are dropped from the request, not echoed.
    await page.goto("/en/search?type=book&type=not-a-type");
    await expect(
      page.getByRole("list", { name: catalog("en").ui.filters.active }),
    ).not.toContainText("not-a-type");
  } finally {
    await context.close();
  }
});

// ── 4. listing detail: hash, practice, add to roadmap ───────────────────────

for (const locale of ["en", "ar"] as const) {
  test(`@prepkit-61-p3 ${locale} listing detail adds to a roadmap, practices the topic and keeps provenance`, async ({
    browser,
  }, testInfo) => {
    test.setTimeout(180_000);
    const m = catalog(locale);
    const db = sql();
    const context = await newContext(
      browser,
      testInfo.project.name,
      locale,
      "detail",
    );
    try {
      const [listing] = await db<{ slug: string; id: string }[]>`
        select slug, id from prepkit_listings
         where slug = 'p32-directory-listing-1' and status = 'approved'`;
      expect(listing, "fixture listing").toBeTruthy();
      const [roadmap] = await db<{ id: string; slug: string; title: string }[]>`
        select id, slug, title from prepkit_roadmaps
         where status = 'approved' and slug = 'p32-directory-roadmap'`;
      expect(roadmap, "fixture roadmap").toBeTruthy();
      const page = await context.newPage();
      const errors = watch(page);
      // Guest: asked to sign in, nothing written.
      await page.goto(`/${locale}/listings/${listing?.slug}`);
      await settled(page);
      const add = page.locator("[data-add-to-roadmap]");
      await add
        .getByRole("button", { name: m.detail.actions.addToRoadmap.add })
        .click();
      await expect(add.getByRole("status")).toContainText(
        m.detail.actions.addToRoadmap.signIn,
      );
      await axe(page, `${locale} listing detail (guest)`);

      // Member: add, see it on the roadmap, remove.
      const userId = await seed(context, "detail");
      await page.reload();
      await settled(page);
      await add.getByRole("combobox").selectOption(roadmap?.id ?? "");
      await add
        .getByRole("button", {
          name: new RegExp(m.detail.actions.addToRoadmap.add),
        })
        .click();
      await expect(add.getByRole("status")).toContainText(roadmap?.title ?? "");
      const [row] = await db`select 1 from prepkit_member_roadmap_listings
        where user_id = ${userId} and listing_id = ${listing?.id ?? ""}`;
      expect(row).toBeTruthy();
      // The curated steps did not change and no step is tracked.
      const [progress] = await db<{ n: number }[]>`
        select count(*)::int as n from prepkit_roadmap_progress where user_id = ${userId}`;
      expect(progress?.n).toBe(0);
      const roadmapPage = await context.newPage();
      await roadmapPage.goto(`/${locale}/roadmaps/${roadmap?.slug}`);
      await settled(roadmapPage);
      const additions = roadmapPage.locator("[data-member-roadmap-additions]");
      await expect(additions).toBeVisible();
      await additions
        .getByRole("button", {
          name: new RegExp(m.detail.actions.addToRoadmap.remove),
        })
        .click();
      await expect(additions).toContainText(
        m.detail.actions.addToRoadmap.removed,
      );
      await roadmapPage.close();

      // Seven-character source version, full value in its title.
      const hash = page
        .locator("[data-pk-provenance] code, footer code")
        .first();
      if (await hash.count()) {
        const full = (await hash.getAttribute("title")) ?? "";
        expect((await hash.textContent())?.trim()).toBe(full.slice(0, 7));
      }
      // Practice this topic when the listing topic has a practice mode.
      const practice = page.locator("[data-listing-practice] a");
      if (await practice.count())
        expect(await practice.getAttribute("href")).toMatch(
          new RegExp(`^/${locale}/member/interviews\\?mode=`),
        );
      expect(errors).toEqual([]);
    } finally {
      await db.end({ timeout: 5 });
      await context.close();
    }
  });
}
