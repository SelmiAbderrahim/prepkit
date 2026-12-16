import { randomUUID } from "node:crypto";

import {
  type Browser,
  type BrowserContext,
  type Page,
  devices,
} from "@playwright/test";
import postgres from "postgres";
import { allowConsoleError, expect, test } from "./support/test";

import ar from "../messages/ar.json" with { type: "json" };
import en from "../messages/en.json" with { type: "json" };
import {
  isCancelledFetchPageError,
  isCancelledPrefetchConsole,
  isCancelledRequest,
  isUnloadNoise,
  trackUnload,
} from "./support/diagnostics";

/**
 * Prompt 62 Phase 5: member area and support. Covers save/unsave and
 * the instant Saved tabs (P2-3), support validation (P1-20, P1-21), the
 * collapsed sidebar tooltips (P2-10), one Settings save and the Arabic email and font
 * (P2-6, P2-9), and the Practice history breadcrumb (P2-5).
 *
 * Needs `E2E_SEED_SECRET` and `TEST_DATABASE_URL` or `DATABASE_URL` (the
 * Saved case writes four synthetic listings and retires them afterwards).
 */

const seedSecret = process.env.E2E_SEED_SECRET;
const databaseUrl = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
const m = en.prepkit;

function device(project: string) {
  if (project === "mobile") return devices["iPhone 15"];
  return project === "webkit"
    ? devices["Desktop Safari"]
    : devices["Desktop Chrome"];
}

/** A stable, per-case client address, so rate limits never couple cases. */
function clientHeaders(label: string) {
  let hash = 0;
  for (const char of label) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  const address = `203.0.113.${10 + (hash % 240)}`;
  return { "x-real-ip": address, "x-forwarded-for": address };
}

async function newContext(
  browser: Browser,
  project: string,
  label: string,
  locale = "en-US",
) {
  const context = await browser.newContext({
    ...device(project),
    locale,
    reducedMotion: "reduce",
    extraHTTPHeaders: clientHeaders(`p62m-${project}-${label}`),
  });
  context.setDefaultNavigationTimeout(90_000);
  context.setDefaultTimeout(30_000);
  return context;
}

function watch(page: Page) {
  const errors: string[] = [];
  trackUnload(page);
  page.on("console", (message) => {
    if (message.type() !== "error") return;
    if (isCancelledPrefetchConsole(message.text())) return;
    if (isUnloadNoise(page, message.text())) return;
    errors.push(`console: ${message.text()}`);
  });
  page.on("pageerror", (error) => {
    if (isCancelledFetchPageError(error.message)) return;
    if (isUnloadNoise(page, error.message)) return;
    errors.push(`page: ${error.message}`);
  });
  page.on("requestfailed", (request) => {
    const failure = request.failure()?.errorText ?? "failed";
    if (isCancelledRequest(failure)) return;
    errors.push(`request: ${request.method()} ${request.url()} ${failure}`);
  });
  return errors;
}

async function seed(context: BrowserContext, label: string) {
  expect(seedSecret, "E2E_SEED_SECRET is required").toBeTruthy();
  const response = await context.request.post("/api/test/seed-session", {
    headers: { "x-e2e-seed-secret": seedSecret as string },
    data: {
      email: `p62m-${label}-${randomUUID().slice(0, 8)}@example.test`,
    },
  });
  expect(response.ok()).toBe(true);
  return (await response.json()) as { user: { id: string; email: string } };
}

async function settled(page: Page) {
  await page.waitForLoadState("networkidle");
}

function sql() {
  expect(databaseUrl, "TEST_DATABASE_URL or DATABASE_URL").toBeTruthy();
  return postgres(databaseUrl as string, { max: 1, prepare: false });
}

/** Two approved synthetic resources named with `token`. */
async function seedListings(db: postgres.Sql, token: string) {
  const attribution = {
    sourceUrl: "https://example.invalid/p62m-source",
    party: "P62 Synthetic Publisher",
    notice: "Synthetic test notice.",
    licenseSnapshotHash: null,
    acquisitionMethod: "manual",
    contentHash: null,
    modificationNote: "Created for the prompt 62 phase 5 browser gate.",
    section: "directory",
  };
  for (let n = 0; n < 2; n += 1) {
    const slug = `${token}-${n}`;
    await db`insert into prepkit_listings
      (slug, title, description, url, type, difficulty, price_model, status,
       source_repo, license, content_mode, attribution)
      values (${slug}, ${`${token} saved set ${n}`},
        ${"Synthetic description for a browser gate."},
        ${`https://example.invalid/${slug}`}, 'book', 'easy', 'free',
        'pending', 'tech-interview-handbook', 'mit', 'original',
        ${db.json(attribution)})`;
    await db`insert into prepkit_listing_tags (listing_id, topic_id)
      select id, 'graphs' from prepkit_listings where slug = ${slug}`;
    await db`insert into prepkit_listing_categories (listing_id, category_id)
      select id, 'algorithms' from prepkit_listings where slug = ${slug}`;
  }
  await db`update prepkit_listings set status = 'approved' where slug like ${`${token}-%`}`;
}

async function retireListings(db: postgres.Sql, token: string) {
  const like = `${token}-%`;
  await db`delete from prepkit_favorites where target_type = 'listing' and target_id in (select id from prepkit_listings where slug like ${like})`;
  await db`delete from prepkit_listing_tags where listing_id in (select id from prepkit_listings where slug like ${like})`;
  await db`delete from prepkit_listing_categories where listing_id in (select id from prepkit_listings where slug like ${like})`;
  await db`update prepkit_listings set status = 'retired' where slug like ${like}`;
}

// Dev servers compile routes on first use; leave room for that.
test.setTimeout(240_000);

test.describe("@prepkit-p62-member saved (P2-3)", () => {
  test("save, switch tabs on the client with the URL in step, then unsave", async ({
    browser,
  }, testInfo) => {
    const db = sql();
    const token = `p62m${randomUUID().slice(0, 6)}`;
    const context = await newContext(browser, testInfo.project.name, "saved");
    try {
      await seedListings(db, token);
      await seed(context, "saved");
      const page = await context.newPage();
      const errors = watch(page);

      await page.goto(`/en/search?q=${token}`);
      await settled(page);
      const card = page.locator("[data-pk-listing-card]").first();
      const save = card.locator("button[aria-pressed]");
      const persisted = page.waitForResponse(
        (r) => r.url().includes("roadmaps.toggleFavorite") && r.ok(),
      );
      await save.click();
      await persisted;
      await expect(save).toHaveAttribute("aria-pressed", "true");

      await page.goto("/en/member/saved");
      await settled(page);
      const visible = page.locator("[data-saved-panel]:not([hidden])");
      await expect(visible).toContainText(token);
      // "All" names each row's kind; a kind tab does not repeat it.
      await expect(visible).toContainText(
        en.prepkit.taxonomy.itemKinds.listing.one,
      );

      // A client switch: no document load, the URL follows, Back works.
      await page.evaluate(() => {
        (window as unknown as { __p62m: number }).__p62m = 1;
      });
      await page.locator('[data-saved-tab="company"]').click();
      await expect(page).toHaveURL(/\/en\/member\/saved\?type=company$/);
      await expect(
        page.locator('[data-saved-panel="company"]:not([hidden])'),
      ).toContainText(m.member.saved.emptyKind.company.title);
      await page.locator('[data-saved-tab="listing"]').click();
      await expect(page).toHaveURL(/type=listing$/);
      const listingPanel = page.locator(
        '[data-saved-panel="listing"]:not([hidden])',
      );
      await expect(listingPanel).toContainText(token);
      await expect(listingPanel).not.toContainText(
        en.prepkit.taxonomy.itemKinds.listing.one,
      );
      await page.goBack();
      await expect(page).toHaveURL(/type=company$/);
      await expect(
        page.locator('[data-saved-panel="company"]:not([hidden])'),
      ).toBeVisible();
      expect(
        await page.evaluate(
          () => (window as unknown as { __p62m?: number }).__p62m,
        ),
      ).toBe(1);

      // The filtered URL also renders on the server, without JavaScript.
      const noJs = await browser.newContext({
        ...device(testInfo.project.name),
        javaScriptEnabled: false,
        storageState: await context.storageState(),
        extraHTTPHeaders: clientHeaders(`p62m-${testInfo.project.name}-nojs`),
      });
      const plain = await noJs.newPage();
      await plain.goto("/en/member/saved?type=company");
      await expect(
        plain.locator('[data-saved-panel="company"]:not([hidden])'),
      ).toContainText(m.member.saved.emptyKind.company.title);
      await expect(
        plain.locator('[data-saved-tab="company"][aria-current="page"]'),
      ).toHaveCount(1);
      await noJs.close();

      // Unsave from the Saved page.
      await page.locator('[data-saved-tab="listing"]').click();
      const removed = page.waitForResponse(
        (r) => r.url().includes("roadmaps.toggleFavorite") && r.ok(),
      );
      await listingPanel
        .getByRole("button", { name: m.member.saved.remove })
        .first()
        .click();
      await removed;
      // Undo stays for five seconds, then the list refreshes.
      await expect(page.locator("[data-saved-undo]")).toBeVisible();
      await expect(
        page.locator('[data-saved-panel="listing"]:not([hidden])'),
      ).toContainText(m.member.saved.emptyKind.listing.title, {
        timeout: 20_000,
      });
      expect(errors).toEqual([]);
    } finally {
      await retireListings(db, token);
      await db.end({ timeout: 5 });
      await context.close();
    }
  });
});

test.describe("@prepkit-p62-member support (P1-20, P1-21)", () => {
  test("empty state, rules up front, per-field errors, then a sent request", async ({
    browser,
  }, testInfo) => {
    const context = await newContext(browser, testInfo.project.name, "support");
    try {
      const { user } = await seed(context, "support");
      const page = await context.newPage();
      const errors = watch(page);
      await page.goto("/en/member/support");
      await settled(page);
      await expect(
        page.getByRole("heading", { name: m.support.emptyTitle }),
      ).toBeVisible();
      await expect(page.getByText(m.support.emptyBody)).toBeVisible();
      await expect(page.getByText(m.support.description)).toBeVisible();

      await page.goto("/en/member/support/new");
      await settled(page);
      await expect(page.getByText("5 to 120 characters.")).toBeVisible();
      await expect(page.getByText(/^20 to 5000 characters\./)).toBeVisible();
      const reply = page.locator("[data-reply-to]");
      await expect(reply).toContainText("We'll reply to:");
      await expect(reply.locator("bdi[dir=ltr]")).toHaveText(user.email);

      const send = page.getByRole("button", { name: m.support.send });
      await expect(send).toBeEnabled();
      const subject = page.getByLabel(/^Subject/);
      const message = page.getByLabel(/^Message/);
      await message.fill("too short");
      await send.click();
      const summary = page.getByRole("alert").filter({
        hasText: m.support.errorSummary,
      });
      await expect(summary).toBeVisible();
      await expect(subject).toBeFocused();
      await expect(subject).toHaveAttribute("aria-invalid", "true");
      await expect(message).toHaveAttribute("aria-invalid", "true");
      await expect(page.getByText("Use at least 20 characters.")).toBeVisible();
      await expect(page.getByText("0/120")).toBeVisible();

      // The send itself is mocked: this case checks the form, not mail.
      await page.route("**/api/trpc/support.create**", (route) =>
        route.fulfill({
          contentType: "application/json",
          body: JSON.stringify([
            { result: { data: { publicId: "PK-ABCDEF12" } } },
          ]),
        }),
      );
      await subject.fill("Cannot open saved items");
      await expect(page.getByText("23/120")).toBeVisible();
      await message.fill("The saved page shows an error after I sign in.");
      await expect(subject).not.toHaveAttribute("aria-invalid", "true");
      // The mocked request id has no page (a 404 after the redirect), so
      // the clean-console check covers everything up to the send.
      expect(errors).toEqual([]);
      allowConsoleError(
        page,
        /status of 404/,
        /\/member\/support\/pk-abcdef12(?:\?|$)/i,
      );
      await send.click();
      // SF.6: one toast placement, at the inline-end bottom corner.
      const toast = page.locator(".pk-toast-region");
      await expect(toast).toContainText(m.support.saved);
      // Dev servers compile the request page on first use.
      await expect(page).toHaveURL(/\/en\/member\/support\/PK-ABCDEF12$/i, {
        timeout: 90_000,
      });
    } finally {
      await context.close();
    }
  });
});

test.describe("@prepkit-p62-member sidebar (P2-10)", () => {
  for (const locale of ["en", "ar"] as const) {
    test(`${locale} collapse and expand, with tips beside the rail @desktop-only`, async ({
      browser,
    }, testInfo) => {
      test.skip(testInfo.project.name === "mobile", "the rail is desktop only");
      const context = await newContext(
        browser,
        testInfo.project.name,
        `sidebar-${locale}`,
      );
      try {
        await seed(context, `sidebar-${locale}`);
        const page = await context.newPage();
        const errors = watch(page);
        const shell = (locale === "ar" ? ar : en).prepkit.shell;
        await page.goto(`/${locale}/member`);
        await settled(page);
        const aside = page.locator("aside[data-pk-sidebar]");
        const collapse = page.getByRole("button", {
          name: shell.member.collapseSidebar,
        });
        const expand = page.getByRole("button", {
          name: shell.member.expandSidebar,
        });
        if ((await aside.getAttribute("data-collapsed")) !== "true")
          await collapse.click();
        await expect(aside).toHaveAttribute("data-collapsed", "true");

        const saved = aside.getByRole("link", { name: shell.member.saved });
        await expect(saved).toHaveAttribute("aria-label", shell.member.saved);
        // Every icon-only link in the rail has a name.
        for (const link of await aside.getByRole("link").all())
          expect(
            (await link.getAttribute("aria-label")) ??
              (await link.textContent()),
          ).toBeTruthy();
        await saved.hover();
        const tip = page.locator("body > [data-pk-portal]");
        await expect(tip).toHaveText(shell.member.saved);
        const rail = (await aside.boundingBox())!;
        const box = (await tip.boundingBox())!;
        // Beside the rail at the inline end, never on top of it.
        if (locale === "ar")
          expect(box.x + box.width).toBeLessThanOrEqual(rail.x);
        else expect(box.x).toBeGreaterThanOrEqual(rail.x + rail.width);
        const link = (await saved.boundingBox())!;
        expect(
          Math.abs(box.y + box.height / 2 - (link.y + link.height / 2)),
        ).toBeLessThan(4);
        await page.keyboard.press("Escape");
        await expect(tip).toHaveCount(0);

        await expand.click();
        await expect(aside).toHaveAttribute("data-collapsed", "false");
        await expect(saved).not.toHaveAttribute("aria-label", /.+/);
        await saved.hover();
        await expect(page.locator("body > [data-pk-portal]")).toHaveCount(0);
        expect(errors).toEqual([]);
      } finally {
        await context.close();
      }
    });
  }
});

test.describe("@prepkit-p62-member settings and history (P2-6, P2-9, P2-5)", () => {
  test("one Save, enabled only by a change, saves both parts", async ({
    browser,
  }, testInfo) => {
    const context = await newContext(
      browser,
      testInfo.project.name,
      "settings",
    );
    try {
      await seed(context, "settings");
      const page = await context.newPage();
      const errors = watch(page);
      await page.goto("/en/member/settings");
      await settled(page);
      const save = page.getByRole("button", {
        name: m.member.settings.save,
        exact: true,
      });
      await expect(save).toHaveCount(1);
      await expect(save).toBeDisabled();
      await expect(page.getByText(m.member.settings.noChanges)).toBeVisible();
      // Exact: an email choice's label also contains "name" (prompt 67).
      await page
        .getByRole("textbox", { name: m.member.settings.name, exact: true })
        .fill("Phase Five");
      await page
        .getByLabel(new RegExp(`^${m.member.settings.newsletter}`))
        .check();
      await expect(save).toBeEnabled();
      const before = await save.boundingBox();
      await save.click();
      await expect(
        // This form's own status: the email choices below have another.
        page
          .locator("form")
          .filter({ has: save })
          .locator("[data-pk-status-slot] [role=status]"),
      ).toContainText(m.member.settings.saved);
      await expect(save).toBeDisabled();
      // The status and the reason line never move the button.
      expect((await save.boundingBox())?.y).toBe(before?.y);
      await page.reload();
      await settled(page);
      await expect(
        page.getByRole("textbox", {
          name: m.member.settings.name,
          exact: true,
        }),
      ).toHaveValue("Phase Five");
      await expect(
        page.getByLabel(new RegExp(`^${m.member.settings.newsletter}`)),
      ).toBeChecked();
      const group = page.getByRole("group", {
        name: m.member.settings.emailsLegend,
      });
      await expect(group).toHaveAccessibleDescription(
        m.member.settings.emailsHint,
      );
      expect(errors).toEqual([]);
    } finally {
      await context.close();
    }
  });

  test("Arabic settings: start-aligned LTR email and the Arabic webfont", async ({
    browser,
  }, testInfo) => {
    const context = await newContext(
      browser,
      testInfo.project.name,
      "settings-ar",
      "ar",
    );
    try {
      const { user } = await seed(context, "settings-ar");
      const page = await context.newPage();
      await page.goto("/ar/member/settings");
      await settled(page);
      const email = page.locator("[data-account-email]");
      await expect(email).toHaveText(user.email);
      await expect(email).toHaveAttribute("dir", "ltr");
      const row = email.locator("xpath=..");
      expect(
        await row.evaluate((node) => getComputedStyle(node).direction),
      ).toBe("rtl");
      // The email sits at the inline start (the right edge) of its row.
      const rowBox = (await row.boundingBox())!;
      const emailBox = (await email.boundingBox())!;
      expect(
        rowBox.x + rowBox.width - (emailBox.x + emailBox.width),
      ).toBeLessThan(2);
      // Arabic text is drawn with the Arabic webfont at a body size.
      await page.evaluate(() => document.fonts.ready);
      const font = await page
        .getByRole("heading", { level: 1 })
        .evaluate((node) => ({
          family: getComputedStyle(node).fontFamily,
          size: Number.parseFloat(getComputedStyle(document.body).fontSize),
          loaded: [...document.fonts].some(
            (face) =>
              /Noto[_ ]Sans[_ ]Arabic/i.test(face.family) &&
              face.status === "loaded",
          ),
        }));
      expect(font.family).toMatch(/^['"]?__Noto_Sans_Arabic|Noto Sans Arabic/);
      expect(font.loaded).toBe(true);
      expect(font.size).toBeGreaterThanOrEqual(16);
    } finally {
      await context.close();
    }
  });

  test("Practice history leads back to Practice (P2-5)", async ({
    browser,
  }, testInfo) => {
    const context = await newContext(browser, testInfo.project.name, "history");
    try {
      await seed(context, "history");
      const page = await context.newPage();
      await page.goto("/en/member/interviews/history");
      await settled(page);
      const trail = page.getByRole("navigation", {
        name: m.ui.breadcrumb.label,
      });
      await expect(
        trail.getByRole("link", { name: m.shell.member.interviews }),
      ).toHaveAttribute("href", "/en/member/interviews");
      await expect(trail.locator('[aria-current="page"]')).toBeVisible();
    } finally {
      await context.close();
    }
  });
});
