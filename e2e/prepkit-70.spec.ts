import { randomUUID } from "node:crypto";

import AxeBuilder from "@axe-core/playwright";
import type { APIRequestContext, BrowserContext, Page } from "@playwright/test";

import { A11Y_ROUTES } from "./support/a11y-routes";
import { expect, test } from "./support/test";

/**
 * Prompt 70 (2026-12-14 audit hardening) browser and HTTP checks, against
 * an E2E-enabled build whose database holds the reviewed seed catalog.
 * Needs E2E_SEED_SECRET (member sessions through the test seed route).
 */
const seedSecret = process.env.E2E_SEED_SECRET;
const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const LISTING = "/listings/100-page-python-intro";
/** Decoded HTML budgets (prompt 70 P1-1, V.2). */
const SEARCH_BUDGET = 150 * 1024;
const LISTING_BUDGET = 120 * 1024;

async function seedMember(
  context: BrowserContext,
  role: "user" | "admin" = "user",
): Promise<void> {
  expect(seedSecret, "E2E_SEED_SECRET is required").toBeTruthy();
  const response = await context.request.post("/api/test/seed-session", {
    headers: { "x-e2e-seed-secret": seedSecret as string },
    data: {
      email: `p70-${randomUUID().slice(0, 8)}@example.test`,
      prepkitRole: role,
    },
  });
  expect(response.ok()).toBe(true);
}

async function html(request: APIRequestContext, path: string) {
  const response = await request.get(path, { maxRedirects: 0 });
  return { response, body: await response.text() };
}

async function settled(page: Page) {
  await page.waitForLoadState("networkidle");
}

test.describe("@prepkit-70 HTML weight and caching", () => {
  test("@budget search and a listing page stay within their decoded budgets", async ({
    request,
  }) => {
    for (const path of [
      "/en/search",
      "/en/search?type=book",
      "/en/search?page=2",
    ]) {
      const { response, body } = await html(request, path);
      expect(response.status(), path).toBe(200);
      expect(Buffer.byteLength(body), path).toBeLessThanOrEqual(SEARCH_BUDGET);
    }
    // The seeded catalog has LISTING. Other databases, such as the fixtures in
    // CI, are measured on their first search result.
    let listing = await html(request, `/en${LISTING}`);
    if (listing.response.status() === 404) {
      const search = await html(request, "/en/search");
      const first = /href="(\/en\/listings\/[a-z0-9-]+)"/.exec(
        search.body,
      )?.[1];
      expect(first, "search must show a listing").toBeTruthy();
      listing = await html(request, first!);
    }
    expect(listing.response.status()).toBe(200);
    expect(Buffer.byteLength(listing.body)).toBeLessThanOrEqual(LISTING_BUDGET);
  });

  test("public HTML is the same for a visitor and a member, nonce and clock aside", async ({
    browser,
  }) => {
    // Twenty full page requests on a shared, loaded host.
    test.slow();
    const visitor = await browser.newContext();
    const member = await browser.newContext();
    await seedMember(member);
    const normalize = (body: string, csp: string | null | undefined) => {
      const nonce = /'nonce-([^']+)'/.exec(csp ?? "")?.[1];
      let out = nonce ? body.split(nonce).join("NONCE") : body;
      // The request clock next-intl hands the client (`now`) is per request,
      // not per viewer.
      out = out.replace(/\$D\d{4}-\d{2}-\d{2}T[\d:.]+Z/g, "$DCLOCK");
      // Where the stream splits the flight data into <script> pushes depends
      // on timing, not on the viewer: join the pushes before comparing.
      out = out.replaceAll(
        '"])</script><script nonce="NONCE">self.__next_f.push([1,"',
        "",
      );
      // The order in which streamed rows arrive also depends on timing:
      // compare the document without the flight scripts, then the flight
      // rows as a sorted list.
      const flight: string[] = [];
      const html = out.replace(
        /<script nonce="NONCE">self\.__next_f\.push\(\[1,"([\s\S]*?)"\]\)<\/script>/g,
        (_match, data: string) => {
          flight.push(data);
          return "";
        },
      );
      const rows = flight.join("").split("\\n").sort();
      return `${html}\n${rows.join("\n")}`;
    };
    for (const path of [
      "/en",
      "/en/search",
      `/en${LISTING}`,
      "/en/roadmaps",
      "/en/roadmaps/system-design-fundamentals",
      "/en/best/algorithms",
      "/en/languages/python",
      "/en/legal/privacy",
      "/en/faq",
    ]) {
      const a = await visitor.request.get(path);
      const b = await member.request.get(path);
      expect(a.headers()["cache-control"], path).toContain("public");
      expect(b.headers()["cache-control"], path).toContain("no-store");
      expect(
        normalize(await b.text(), b.headers()["content-security-policy"]),
        path,
      ).toBe(normalize(await a.text(), a.headers()["content-security-policy"]));
    }
    await visitor.close();
    await member.close();
  });
});

test.describe("@prepkit-70 query parameters", () => {
  test("drops rev and invalid values permanently, and clamps the page temporarily", async ({
    browser,
    request,
  }) => {
    const rev = await request.get("/en/search?page=2&rev=1765700000000", {
      maxRedirects: 0,
    });
    expect(rev.status()).toBe(308);
    expect(rev.headers().location).toMatch(/\/en\/search\?page=2$/);
    const invalid = await request.get("/en/search?page=abc&q=python", {
      maxRedirects: 0,
    });
    expect(invalid.status()).toBe(308);
    expect(invalid.headers().location).toMatch(/\/en\/search\?q=python$/);
    const range = await request.get("/en/search?page=999", {
      maxRedirects: 0,
    });
    expect(range.status()).toBe(307);
    expect(range.headers().location).toMatch(/\/en\/search(\?page=\d+)?$/);
    const member = await browser.newContext();
    await seedMember(member);
    const saved = await member.request.get("/en/member/saved?page=abc", {
      maxRedirects: 0,
    });
    expect(saved.status()).toBe(308);
    expect(saved.headers().location).toMatch(/\/en\/member\/saved$/);
    await member.close();
  });

  test("pagination links carry no revision pin and stay stable", async ({
    request,
  }) => {
    const first = (await html(request, "/en/search")).body;
    const second = (await html(request, "/en/search")).body;
    const hrefs = (body: string) =>
      [...body.matchAll(/href="([^"]*page=\d+[^"]*)"/g)].map((m) => m[1]);
    expect(hrefs(first).length).toBeGreaterThan(0);
    expect(hrefs(first).join(" ")).not.toContain("rev=");
    expect(hrefs(second)).toEqual(hrefs(first));
  });
});

test.describe("@prepkit-70 navigation feedback", () => {
  for (const locale of ["en", "ar"] as const)
    test(`shows the route progress bar within 200 ms (${locale})`, async ({
      page,
    }, testInfo) => {
      await page.goto(`/${locale}${LISTING}`);
      await settled(page);
      await page.route(`**/${locale}/roadmaps**`, async (route) => {
        await new Promise((resolve) => setTimeout(resolve, 1500));
        await route.continue();
      });
      // The header's Directory menu holds the roadmap index link; phones have
      // the menu drawer instead.
      const phone = testInfo.project.name === "mobile";
      await page
        .locator(
          phone
            ? "header button[aria-haspopup='dialog']"
            : "header nav button[aria-haspopup='menu']",
        )
        .filter({ visible: true })
        .first()
        .click();
      const link = (
        phone
          ? page.getByRole("dialog").getByRole("link")
          : page.getByRole("menuitem")
      )
        .and(page.locator(`[href="/${locale}/roadmaps"]`))
        .first();
      await link.waitFor();
      // Timed in the page, from the browser's own click time to the bar
      // switching on: WebKit's `click()` can return after the navigation.
      await page.evaluate(() => {
        const bar = document.querySelector("[data-pk-route-progress]");
        if (!bar) throw new Error("route progress bar is not mounted");
        let clickAt: number | undefined;
        let barAt: number | undefined;
        const report = () => {
          if (clickAt === undefined || barAt === undefined) return;
          // Session storage outlives the navigation; the page's DOM may not.
          sessionStorage.setItem("pk:bar-ms", String(barAt - clickAt));
        };
        window.addEventListener(
          "click",
          (event) => {
            clickAt = event.timeStamp;
            report();
          },
          { capture: true, once: true },
        );
        const observer = new MutationObserver(() => {
          if (bar.getAttribute("data-pk-route-progress") !== "loading") return;
          observer.disconnect();
          const onAt = performance.now();
          // Reduced motion applies the visibility change one frame later, so
          // the time counts only once a frame really shows the bar.
          const shown = () => {
            if (bar.getAttribute("data-pk-route-progress") !== "loading")
              return;
            if (getComputedStyle(bar).visibility !== "visible") {
              requestAnimationFrame(shown);
              return;
            }
            barAt = onAt;
            report();
          };
          shown();
        });
        observer.observe(bar, { attributes: true });
      });
      await link.click();
      const read = () =>
        page
          .evaluate(() => sessionStorage.getItem("pk:bar-ms"))
          .catch(() => null);
      await expect.poll(read, { timeout: 10_000 }).not.toBeNull();
      const latency = Number(await read());
      test.info().annotations.push({
        type: "route-progress-latency-ms",
        description: latency.toFixed(1),
      });
      expect(latency).toBeLessThanOrEqual(200);
      await page.waitForURL(`**/${locale}/roadmaps`);
      await expect(
        page.locator('[data-pk-route-progress="loading"]'),
      ).toHaveCount(0);
    });
});

test.describe("@prepkit-70 listing detail", () => {
  for (const locale of ["en", "ar"] as const)
    test(`opening the report form does not move the main column (${locale})`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 1280, height: 900 });
      await page.goto(`/${locale}${LISTING}`);
      await settled(page);
      const main = page.locator("[data-listing-layout] > div").last();
      const before = await main.boundingBox();
      // The report entry is the rail's only disclosure button.
      await page
        .locator('[data-listing-rail] button[aria-expanded="false"]')
        .first()
        .click();
      await expect(
        page.locator("[data-listing-rail] textarea").first(),
      ).toBeVisible();
      const after = await main.boundingBox();
      expect(after?.y).toBe(before?.y);
      expect(after?.x).toBe(before?.x);
    });
});

test.describe("@prepkit-70 save feedback", () => {
  test("unsave offers Undo for five seconds; Undo saves again", async ({
    browser,
  }) => {
    // Waits out the five-second Undo window on a shared, loaded host.
    test.slow();
    const context = await browser.newContext();
    await seedMember(context);
    const page = await context.newPage();
    await page.goto("/en/search?type=book");
    await settled(page);
    const save = page
      .locator("[data-pk-listing-card]")
      .first()
      .getByRole("button", { name: /^Save/ });
    await save.click();
    await expect(save).toHaveAttribute("aria-pressed", "true");
    await save.click();
    await expect(save).toHaveAttribute("aria-pressed", "false");
    const undo = page.getByRole("button", { name: /^Undo/ }).first();
    await expect(undo).toBeVisible();
    await undo.focus();
    await page.keyboard.press("Enter");
    await expect(save).toHaveAttribute("aria-pressed", "true");
    await save.click();
    await expect(page.getByRole("button", { name: /^Undo/ })).toHaveCount(1);
    await page.waitForTimeout(5500);
    await expect(page.getByRole("button", { name: /^Undo/ })).toHaveCount(0);
    await context.close();
  });
});

test.describe("@prepkit-70 sorts", () => {
  test("difficulty sorts are disabled with a reason where no result has a level", async ({
    page,
  }) => {
    await page.goto("/en/search?type=book");
    await settled(page);
    const select = page.locator("#pk-search-sort");
    for (const value of ["difficulty_asc", "difficulty_desc"])
      await expect(select.locator(`option[value="${value}"]`)).toBeDisabled();
    await expect(select).toHaveAttribute(
      "aria-describedby",
      "pk-search-sort-note",
    );
    await page.goto("/en/search?type=book&sort=difficulty_asc");
    await expect(page.locator("[data-pk-sort-ignored]")).toBeVisible();
  });
});

test.describe("@prepkit-70 landmarks and 404s", () => {
  test("every route family has exactly one main#main-content in its raw HTML", async ({
    request,
  }) => {
    for (const path of [
      "/en",
      "/en/search",
      "/en/search?type=book",
      `/en${LISTING}`,
      "/en/roadmaps",
      "/en/roadmaps/system-design-fundamentals",
      "/en/languages/python",
      "/en/best/algorithms",
      "/en/legal/privacy",
      "/en/faq",
      "/en/submit",
      "/en/sign-in",
      "/ar/search",
    ]) {
      const body = (await html(request, path)).body;
      expect(body.match(/<main\b/g)?.length, path).toBe(1);
      expect(body.match(/id="main-content"/g)?.length, path).toBe(1);
    }
  });

  test("every not-found family answers 404 with one localized, branded title", async ({
    request,
  }) => {
    for (const [path, locale] of [
      ["/en/p70-no-such-page", "en"],
      ["/en/listings/p70-no-such-listing", "en"],
      ["/en/legal/p70-no-such-policy", "en"],
      ["/en/best/p70-no-such", "en"],
      ["/ar/p70-no-such-page", "ar"],
    ] as const) {
      const response = await request.get(path, { maxRedirects: 0 });
      expect(response.status(), path).toBe(404);
      const body = await response.text();
      const title = /<title>([^<]*)<\/title>/.exec(body)?.[1] ?? "";
      expect(title, path).toMatch(/ · PrepKit$/);
      expect(body, path).toMatch(/<meta name="robots" content="noindex/);
      if (locale === "en")
        expect(title.replace(/&#x27;|&apos;/g, "'"), path).toBe(
          "We couldn't find that page · PrepKit",
        );
    }
  });
});

test.describe("@prepkit-70 focus", () => {
  for (const locale of ["en", "ar"] as const)
    test(`Escape returns focus to the palette trigger (${locale})`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 1280, height: 900 });
      await page.goto(`/${locale}/roadmaps`);
      await settled(page);
      const trigger = page
        .locator("button[data-pk-palette-trigger]")
        .filter({ visible: true })
        .first();
      await trigger.click();
      await expect(page.locator("[data-pk-palette]")).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(page.locator("[data-pk-palette]")).toHaveCount(0);
      await expect(trigger).toBeFocused();
      // Opened by shortcut, it returns to the same trigger.
      await page.locator("body").click({ position: { x: 5, y: 400 } });
      await page.keyboard.press("Control+k");
      await expect(page.locator("[data-pk-palette]")).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(trigger).toBeFocused();
    });

  for (const locale of ["en", "ar"] as const)
    test(`the skip link sits above the header and does not cover the logo (${locale})`, async ({
      page,
    }) => {
      await page.goto(`/${locale}/roadmaps`);
      await settled(page);
      await page.keyboard.press("Tab");
      const skip = page.locator('a[href="#main-content"]').first();
      await expect(skip).toBeFocused();
      const skipBox = await skip.boundingBox();
      const logo = await page
        .locator("header a")
        .filter({ visible: true })
        .first()
        .boundingBox();
      expect(skipBox && logo).toBeTruthy();
      const overlaps =
        skipBox &&
        logo &&
        skipBox.x < logo.x + logo.width &&
        skipBox.x + skipBox.width > logo.x &&
        skipBox.y < logo.y + logo.height &&
        skipBox.y + skipBox.height > logo.y;
      expect(overlaps).toBe(false);
      const z = await skip.evaluate((node) => getComputedStyle(node).zIndex);
      expect(Number(z)).toBeGreaterThanOrEqual(100);
    });
});

test.describe("@prepkit-70 @a11y top routes", () => {
  for (const locale of ["en", "ar"] as const)
    for (const route of A11Y_ROUTES)
      test(`@a11y ${route.id} (${locale}) has no serious or critical violations`, async ({
        browser,
      }) => {
        const context = await browser.newContext();
        if (route.member) await seedMember(context);
        const page = await context.newPage();
        const response = await page.goto(`/${locale}${route.path}`);
        expect(response?.status(), route.path).toBeLessThan(400);
        await settled(page);
        const result = await new AxeBuilder({ page })
          .withTags(AXE_TAGS)
          .analyze();
        const blocking = result.violations.filter(
          (item) => item.impact === "serious" || item.impact === "critical",
        );
        expect(
          blocking.map((item) => `${item.id}: ${item.nodes.length}`),
          `${locale}${route.path}`,
        ).toEqual([]);
        await context.close();
      });
});

test.describe("@prepkit-70 RTL (P3-1)", () => {
  test("ar header and member sidebar: LTR key hint, mirrored direction icons", async ({
    browser,
  }, testInfo) => {
    const context = await browser.newContext({
      viewport: { width: 1280, height: 900 },
    });
    await seedMember(context);
    const page = await context.newPage();
    // The search page has its own field, so the header palette (and its
    // key hint) shows on other pages.
    await page.goto("/ar/roadmaps");
    const header = page.locator("header").first();
    await expect(header).toBeVisible();
    const kbd = header.locator("kbd[data-pk-shortcut]");
    await expect(kbd).toHaveAttribute("dir", "ltr");
    await expect(kbd).not.toHaveAttribute("data-pk-shortcut", "pending");
    await header.screenshot({
      path: testInfo.outputPath("p70-rtl-header-ar.png"),
    });
    await page.goto("/ar/member");
    const sidebar = page
      .locator("aside")
      .filter({ has: page.locator("nav") })
      .first();
    await expect(sidebar).toBeVisible();
    // The sidebar toggle and the public-directory arrow mirror in RTL.
    await expect(
      sidebar.locator("button svg.rtl\\:-scale-x-100").first(),
    ).toBeVisible();
    await expect(
      sidebar.locator("[data-pk-member-directory] svg.rtl\\:-scale-x-100"),
    ).toHaveCount(1);
    await sidebar.screenshot({
      path: testInfo.outputPath("p70-rtl-member-sidebar-ar.png"),
    });
    // Nothing overflows the page horizontally in Arabic.
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
    await context.close();
  });
});
