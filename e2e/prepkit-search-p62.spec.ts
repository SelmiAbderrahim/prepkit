import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";

import { type Browser, type Page, devices } from "@playwright/test";
import postgres from "postgres";
import { expect, test } from "./support/test";

import { trackUnload } from "./support/diagnostics";

/**
 * Prompt 62 Phase 3 search UI gates (P1-23, P1-26, P1-27):
 *
 * - a facet change dims the results (`aria-busy`) and says "Updating
 *   results" before the next page arrives
 * - facets are multi-select checkboxes in a GET form: two types OR together
 *   in the URL, siblings stay offered with counts, a chip removes one value
 * - a facet every result shares (one price) is not offered; unknown level
 *   and price badges are not shown on cards
 * - "Showing 1 to 20 of N" uses the live total, numbered pages move it
 * - the command palette hint is platform-neutral in SSR and resolves after
 *   hydration; its results are a listbox driven by ArrowUp/ArrowDown + Enter
 * - the search field's clear button empties it and keeps focus there
 *
 * Listings are synthetic, approved directly in the disposable database and
 * named with a per-run token, so every query only sees this run's rows.
 */

type Catalog = Record<string, any>;

const databaseUrl = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;

function catalog(): Catalog {
  return JSON.parse(readFileSync("messages/en.json", "utf8")).prepkit;
}

function sql() {
  expect(databaseUrl, "TEST_DATABASE_URL or DATABASE_URL").toBeTruthy();
  return postgres(databaseUrl as string, { max: 1, prepare: false });
}

function projectDevice(name: string) {
  if (name === "mobile") return devices["iPhone 15"];
  return name === "webkit"
    ? devices["Desktop Safari"]
    : devices["Desktop Chrome"];
}

async function newContext(browser: Browser, project: string, label: string) {
  const address = `198.51.100.${20 + (label.length % 200)}`;
  const context = await browser.newContext({
    ...projectDevice(project),
    locale: "en-US",
    reducedMotion: "reduce",
    extraHTTPHeaders: { "x-real-ip": address, "x-forwarded-for": address },
  });
  context.setDefaultNavigationTimeout(60_000);
  context.setDefaultTimeout(30_000);
  return context;
}

/**
 * 25 approved listings: 10 books and 15 resources, every one "free" (so
 * the price facet narrows nothing) and every level "unknown".
 */
async function seedListings(db: postgres.Sql, token: string) {
  const attribution = {
    sourceUrl: "https://example.invalid/p62-p3-source",
    party: "P62 Synthetic Publisher",
    notice: "Synthetic test notice.",
    licenseSnapshotHash: null,
    acquisitionMethod: "manual",
    contentHash: null,
    modificationNote: "Created for the prompt 62 phase 3 browser gate.",
    section: "directory",
  };
  for (let n = 0; n < 25; n += 1) {
    const slug = `${token}-${String(n).padStart(2, "0")}`;
    await db`insert into prepkit_listings
      (slug, title, description, url, type, difficulty, price_model, status,
       source_repo, license, content_mode, attribution)
      values (${slug}, ${`${token} practice set ${n}`},
        ${"Synthetic description for a browser gate."},
        ${`https://example.invalid/${slug}`}, ${n < 10 ? "book" : "resource"},
        'unknown', 'free', 'pending',
        'tech-interview-handbook', 'mit', 'original', ${db.json(attribution)})`;
    await db`insert into prepkit_listing_categories (listing_id, category_id)
      select id, ${n % 2 ? "algorithms" : "system-design"} from prepkit_listings where slug = ${slug}`;
  }
  await db`update prepkit_listings set status = 'approved' where slug like ${`${token}-%`}`;
}

async function cleanup(db: postgres.Sql, token: string) {
  await db`delete from prepkit_listings where slug like ${`${token}-%`}`;
  await db.end();
}

async function settled(page: Page) {
  await page.waitForLoadState("networkidle");
}

test.describe("@prepkit-62-p3 search UI", () => {
  test("facets: pending feedback, multi-select, hidden shared facet, removable chips @desktop-only", async ({
    browser,
  }, testInfo) => {
    test.skip(
      testInfo.project.name === "mobile",
      "The phone drawer is covered by prepkit-61-phase3; this checks the rail.",
    );
    test.setTimeout(180_000);
    const m = catalog();
    const db = sql();
    const token = `p62p3${randomUUID().slice(0, 6)}`;
    const context = await newContext(browser, testInfo.project.name, "facet");
    try {
      await seedListings(db, token);
      const page = await context.newPage();
      trackUnload(page);
      await page.goto(`/en/search?q=${token}`);
      await settled(page);
      const rail = page.locator("aside");
      // Every result is free: the price group cannot narrow, so it is gone.
      await expect(
        rail.getByRole("group", { name: m.ui.filters.groups.price }),
      ).toHaveCount(0);
      // Unknown levels and prices are no badge on the cards.
      const cards = page.locator("[data-pk-listing-card]");
      await expect(cards.first()).toBeVisible();
      await expect(
        cards.getByText(m.registries.difficultyLevels.unknown, { exact: true }),
      ).toHaveCount(0);

      // Hold the next document so the pending state is observable.
      let release: () => void = () => {};
      const held = new Promise<void>((resolve) => {
        release = resolve;
      });
      await page.route(/\/en\/search\?.*type=book/, async (route) => {
        if (route.request().resourceType() === "document") await held;
        await route.continue();
      });
      const book = rail.getByRole("checkbox", {
        name: new RegExp(m.registries.listingTypes.book),
      });
      await book.check();
      const results = page.locator("[data-pk-pending]");
      await expect(results).toHaveAttribute("aria-busy", "true");
      await expect(rail.locator("[data-pk-facets-status]")).toHaveText(
        m.search.facetsUpdating,
      );
      release();
      await page.waitForURL(/type=book/);
      await settled(page);
      await page.unroute(/\/en\/search\?.*type=book/);

      // The sibling stays offered with its count while books are on.
      const resource = page.locator("aside").getByRole("checkbox", {
        name: new RegExp(m.registries.listingTypes.resource),
      });
      await expect(resource).not.toBeChecked();
      await expect(resource.locator("xpath=ancestor::label")).toContainText(
        "15",
      );
      await resource.check();
      await page.waitForURL(/type=book&type=resource|type=resource&type=book/);
      await settled(page);
      await expect(page.locator("[data-pk-result-range]")).toContainText("25");
      for (const name of ["book", "resource"])
        await expect(
          page.locator("aside").getByRole("checkbox", {
            name: new RegExp(m.registries.listingTypes[name]),
          }),
        ).toBeChecked();

      // A chip removes one value; the other stays.
      await page
        .getByRole("link", {
          name: m.ui.filters.remove.replace(
            "{label}",
            m.registries.listingTypes.book,
          ),
        })
        .click();
      await page.waitForURL((url) => !url.search.includes("type=book"));
      await settled(page);
      await expect(page.locator("[data-pk-result-range]")).toContainText("15");
    } finally {
      await context.close();
      await cleanup(db, token);
    }
  });

  test("pagination shows the live range and numbered pages", async ({
    browser,
  }, testInfo) => {
    test.setTimeout(120_000);
    const m = catalog();
    const db = sql();
    const token = `p62p3${randomUUID().slice(0, 6)}`;
    const context = await newContext(browser, testInfo.project.name, "pages");
    try {
      await seedListings(db, token);
      const page = await context.newPage();
      trackUnload(page);
      await page.goto(`/en/search?q=${token}`);
      await settled(page);
      const range = page.locator("[data-pk-result-range]");
      await expect(range).toHaveText(/Showing 1 to 20 of 25 results/);
      const pages = page.getByRole("navigation", {
        name: m.search.paginationLabel,
      });
      await expect(pages.locator('a[aria-current="page"]')).toHaveText("1");
      await expect(
        pages.getByRole("link", { name: m.search.previousPage }),
      ).toHaveCount(0);
      await pages.getByRole("link", { name: m.search.nextPageShort }).click();
      await page.waitForURL(/page=2/);
      await settled(page);
      await expect(range).toHaveText(/Showing 21 to 25 of 25 results/);
      await expect(
        page
          .getByRole("navigation", { name: m.search.paginationLabel })
          .locator('a[aria-current="page"]'),
      ).toHaveText("2");
    } finally {
      await context.close();
      await cleanup(db, token);
    }
  });

  test("palette hint, listbox keyboard navigation and the clear button @desktop-only", async ({
    browser,
  }, testInfo) => {
    test.skip(
      testInfo.project.name === "mobile",
      "The shortcut hint is desktop-only; the listbox is covered on desktop.",
    );
    test.setTimeout(120_000);
    const m = catalog();
    const db = sql();
    const token = `p62p3${randomUUID().slice(0, 6)}`;
    const context = await newContext(browser, testInfo.project.name, "palette");
    try {
      await seedListings(db, token);
      // SSR never guesses the platform.
      const html = await (await context.request.get("/en")).text();
      expect(html).not.toContain("⌘K");
      expect(html).not.toContain("Ctrl K");
      const page = await context.newPage();
      trackUnload(page);
      await page.route("https://example.invalid/**", (route) =>
        route.fulfill({
          status: 200,
          contentType: "text/html",
          body: "<!doctype html><title>Original</title><p>Original</p>",
        }),
      );
      await page.goto("/en");
      await settled(page);
      const trigger = page.locator("button[data-pk-palette-trigger]");
      await expect(trigger.locator("kbd")).toHaveText(/^(⌘K|Ctrl K)$/);
      await trigger.click();
      const dialog = page.getByRole("dialog");
      const field = dialog.getByRole("combobox");
      await field.fill(token);
      const listbox = dialog.getByRole("listbox");
      await expect(listbox.getByRole("option")).toHaveCount(5);
      // Each suggestion names its listing type (the 25 seeded rows tie on
      // relevance, so which type comes first is not fixed) and never shows
      // a raw catalog key.
      await expect(listbox.getByRole("option").first()).toContainText(
        new RegExp(
          `${m.registries.listingTypes.book}|${m.registries.listingTypes.resource}`,
        ),
      );
      await expect(listbox).not.toContainText("prepkit.");
      await expect(field).toHaveAttribute("aria-expanded", "true");
      await field.press("ArrowDown");
      await field.press("ArrowDown");
      const second = listbox.getByRole("option").nth(1);
      await expect(second).toHaveAttribute("aria-selected", "true");
      const id = await second.getAttribute("id");
      await expect(field).toHaveAttribute("aria-activedescendant", id ?? "");
      await expect(field).toBeFocused();
      const href = await second.getAttribute("href");
      await field.press("Enter");
      await page.waitForURL(href ?? "");

      // Clear button on the search page: empties the field, keeps focus.
      await page.goto(`/en/search?q=${token}`);
      await settled(page);
      const box = page.locator("#pk-search-page-q");
      await page.getByRole("button", { name: m.ui.search.clear }).click();
      await expect(box).toHaveValue("");
      await expect(box).toBeFocused();
    } finally {
      await context.close();
      await cleanup(db, token);
    }
  });
});
