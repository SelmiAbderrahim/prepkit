import type { BrowserContext, Locator, Page } from "@playwright/test";
import { expect, test } from "./support/test";

/**
 * Prompt 62 P0-4: clicks before and during hydration, and navigation
 * feedback, on a 4x CPU-throttled Chromium (a mid-range phone).
 *
 * - A JS-only button is either disabled and `aria-busy` until its tree
 *   hydrates, or it works; it is never an enabled button that drops the
 *   click. An init script watches every `data-pk-hydration-gate` button
 *   from the first parsed byte and records any violation.
 * - Links and the facet form work as plain HTML; a facet ticked before
 *   hydration is replayed once the enhancer mounts.
 * - A navigation shows the route progress bar within 100 ms of the click.
 *
 * To make "before hydration" deterministic rather than a race with the
 * throttled CPU, the first-click cases hold every script response until the
 * click has happened (or the pre-hydration state was asserted), then
 * release them.
 */

const seedSecret = process.env.E2E_SEED_SECRET;
const SLOW = 180_000;

test.beforeEach(({ browserName }) => {
  test.skip(browserName !== "chromium", "CDP CPU throttling is Chromium-only");
  test.setTimeout(SLOW * 2);
});

async function throttled(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  await page.addInitScript(() => {
    const w = window as unknown as {
      __pkGateViolations: string[];
      __pkGateSeenPending: number;
    };
    w.__pkGateViolations = [];
    w.__pkGateSeenPending = 0;
    const check = (node: Node) => {
      if (!(node instanceof HTMLButtonElement)) return;
      const gate = node.dataset.pkHydrationGate;
      if (gate !== "pending") return;
      w.__pkGateSeenPending += 1;
      if (!node.disabled || node.getAttribute("aria-busy") !== "true")
        w.__pkGateViolations.push(node.outerHTML.slice(0, 160));
    };
    new MutationObserver((records) => {
      for (const record of records) {
        if (record.type === "attributes") check(record.target);
        for (const added of record.addedNodes) {
          check(added);
          if (added instanceof Element)
            for (const button of added.querySelectorAll("button"))
              check(button);
        }
      }
    }).observe(document, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["disabled", "aria-busy", "data-pk-hydration-gate"],
    });
  });
}

/** Holds JavaScript responses until `release()`: the page cannot hydrate. */
async function holdScripts(page: Page) {
  let release = () => {};
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(/\/_next\/static\/.*\.js(\?|$)/, async (route) => {
    await released;
    await route.continue();
  });
  return release;
}

async function expectNoGateViolations(page: Page) {
  const violations = await page.evaluate(
    () =>
      (window as unknown as { __pkGateViolations: string[] })
        .__pkGateViolations,
  );
  expect(violations).toEqual([]);
}

/** The state a control was in when the test first saw it. */
async function gateState(control: Locator) {
  return control.evaluate((node) => ({
    gate: (node as HTMLElement).dataset.pkHydrationGate ?? null,
    disabled: (node as HTMLButtonElement).disabled,
    busy: node.getAttribute("aria-busy"),
  }));
}

async function seedMember(context: BrowserContext) {
  expect(seedSecret, "E2E_SEED_SECRET is required").toBeTruthy();
  const response = await context.request.post("/api/test/seed-session", {
    headers: { "x-e2e-seed-secret": seedSecret as string },
    data: {
      email: "prepkit-hydration-en@example.test",
      prepkitRole: "user",
    },
  });
  expect(response.ok()).toBe(true);
}

/**
 * Clicks `link` and returns how long after the click the progress bar
 * reported `loading`, measured inside the page.
 */
async function progressLatency(page: Page, link: Locator) {
  // Measure the bar, not input delay from unrelated start-up work: let the
  // throttled page settle first. Hover first, as a pointer does before a
  // click: Playwright's click moves and clicks at once, so the link's
  // hover prefetch work otherwise sits between the click and its dispatch.
  await link.hover();
  await page.waitForLoadState("networkidle");
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        let quiet = 0;
        const tick = () =>
          requestIdleCallback(
            (deadline) => {
              quiet = deadline.timeRemaining() > 20 ? quiet + 1 : 0;
              if (quiet >= 3) resolve();
              else tick();
            },
            { timeout: 1_000 },
          );
        tick();
      }),
  );
  await page.evaluate(() => {
    sessionStorage.removeItem("pk:click-at");
    sessionStorage.removeItem("pk:bar-at");
    // The clock starts when the browser created the click event
    // (`timeStamp`), so listener order does not matter.
    document.addEventListener(
      "click",
      (event) => {
        sessionStorage.setItem("pk:click-at", String(event.timeStamp));
      },
      { capture: true, once: true },
    );
    const bar = document.querySelector("[data-pk-route-progress]");
    if (!bar) throw new Error("route progress bar is not mounted");
    new MutationObserver((_, observer) => {
      if (bar.getAttribute("data-pk-route-progress") === "loading") {
        sessionStorage.setItem("pk:bar-at", String(performance.now()));
        observer.disconnect();
      }
    }).observe(bar, { attributes: true });
  });
  await link.click();
  // Some links (search result cards) load a new document, so the two times
  // are kept in this tab's session storage, not on `window`.
  const read = () =>
    page
      .evaluate(() => {
        const click = sessionStorage.getItem("pk:click-at");
        const bar = sessionStorage.getItem("pk:bar-at");
        return click && bar ? Number(bar) - Number(click) : null;
      })
      .catch(() => null);
  await expect.poll(read, { timeout: 20_000 }).not.toBeNull();
  const latency = (await read()) ?? Number.POSITIVE_INFINITY;
  test.info().annotations.push({
    type: "route-progress-latency-ms",
    description: latency.toFixed(1),
  });
  return latency;
}

test("@prepkit-hydration search: first Tool facet click applies the filter", async ({
  page,
}) => {
  await throttled(page);
  const release = await holdScripts(page);
  await page.goto("/en/search", { waitUntil: "commit", timeout: SLOW });
  // SF.4 PkCheckbox: the label wraps the native box (no `for`).
  const tool = page
    .locator("label")
    .filter({ has: page.locator("#pk-rail-type-tool") });
  await tool.waitFor({ timeout: SLOW });
  // Before hydration: the native checkbox takes the click...
  await tool.click();
  await expect(page.locator("#pk-rail-type-tool")).toBeChecked();
  expect(page.url()).not.toMatch(/type=tool/);
  // ...and the enhancer replays it as soon as the page hydrates.
  release();
  await page.waitForURL(/[?&]type=tool\b/, { timeout: SLOW });
  await expect(page.locator("#pk-rail-type-tool")).toBeChecked({
    timeout: SLOW,
  });
  await expectNoGateViolations(page);
});

test("@prepkit-hydration search: first listing detail link click navigates", async ({
  page,
}) => {
  await throttled(page);
  const release = await holdScripts(page);
  await page.goto("/en/search", { waitUntil: "commit", timeout: SLOW });
  const detail = page.locator('article a[href^="/en/listings/"]').first();
  await detail.waitFor({ timeout: SLOW });
  const href = await detail.getAttribute("href");
  // No JavaScript has run: a plain link still navigates.
  await detail.click({ noWaitAfter: true });
  await page.waitForURL(`**${href}`, { timeout: SLOW, waitUntil: "commit" });
  release();
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible({
    timeout: SLOW,
  });
});

test("@prepkit-hydration search: a navigation shows the progress bar within 100 ms", async ({
  page,
}) => {
  await throttled(page);
  await page.goto("/en/search", { timeout: SLOW });
  await page
    .locator('[data-pk-hydration-gate="ready"]')
    .first()
    .waitFor({ state: "attached", timeout: SLOW });
  const detail = page.locator('article a[href^="/en/listings/"]').first();
  const latency = await progressLatency(page, detail);
  expect(latency).toBeLessThan(100);
  await page.waitForURL(/\/en\/listings\//, { timeout: SLOW });
  await expect(page.locator("[data-pk-route-progress]")).toHaveAttribute(
    "data-pk-route-progress",
    /done|idle/,
    { timeout: SLOW },
  );
});

test("@prepkit-hydration member: theme toggle and sidebar collapse take the first click", async ({
  page,
  context,
}) => {
  await seedMember(context);
  await throttled(page);
  const release = await holdScripts(page);
  await page.goto("/en/member", { waitUntil: "commit", timeout: SLOW });

  const theme = page
    .getByRole("button", { name: "Toggle theme" })
    .filter({ visible: true })
    .first();
  await theme.waitFor({ timeout: SLOW });
  const collapse = page.locator("aside button[aria-keyshortcuts]");
  // Before hydration both JS-only buttons are visibly disabled and busy.
  for (const control of [theme, collapse])
    expect(await gateState(control)).toEqual({
      gate: "pending",
      disabled: true,
      busy: "true",
    });
  release();
  const darkBefore = await page.evaluate(() =>
    document.documentElement.classList.contains("dark"),
  );
  // Playwright waits for the button to be enabled: the first click lands
  // and opens the Light / Dark / System menu (P1-2).
  await theme.click({ timeout: SLOW });
  await page
    .getByRole("menuitemradio", { name: darkBefore ? "Light" : "Dark" })
    .click({ timeout: SLOW });
  await expect
    .poll(() =>
      page.evaluate(() => document.documentElement.classList.contains("dark")),
    )
    .toBe(!darkBefore);

  const expanded = await collapse.getAttribute("aria-expanded");
  await collapse.click({ timeout: SLOW });
  await expect(collapse).toHaveAttribute(
    "aria-expanded",
    expanded === "true" ? "false" : "true",
  );
  await expectNoGateViolations(page);

  // A sidebar link shows navigation feedback within 100 ms.
  const saved = page.locator('aside a[href="/en/member/saved"]');
  const latency = await progressLatency(page, saved);
  expect(latency).toBeLessThan(100);
  await page.waitForURL(/\/en\/member\/saved/, { timeout: SLOW });
});

test("@prepkit-hydration home: Continue to practice opens sign-in on every click", async ({
  page,
}) => {
  await throttled(page);
  const release = await holdScripts(page);
  await page.goto("/en", { waitUntil: "commit", timeout: SLOW });
  const answer = page.locator("textarea").first();
  await answer.waitFor({ timeout: SLOW });
  // Typed before hydration: kept, not wiped by the first client render.
  await answer.fill("I would start from a hash map of seen values.");
  const submit = page
    .getByRole("button", { name: "Continue to practice" })
    .filter({ visible: true })
    .first();
  expect(await gateState(submit)).toEqual({
    gate: "pending",
    disabled: true,
    busy: "true",
  });
  release();
  await submit.click({ timeout: SLOW });
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible({ timeout: SLOW });
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden({ timeout: SLOW });
  // The second click (the one QA saw lost) opens it again.
  await submit.click({ timeout: SLOW });
  await expect(dialog).toBeVisible({ timeout: SLOW });
  await expect(answer).toHaveValue(
    "I would start from a hash map of seen values.",
  );
  await expectNoGateViolations(page);
});
