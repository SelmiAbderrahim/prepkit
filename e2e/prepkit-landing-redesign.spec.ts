import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { expect, test } from "./support/test";

/**
 * Regression coverage for the landing redesign and the audit bugs it fixed
 * (2026-10). Every assertion holds with an empty directory, which is the
 * production state until editors approve the first listings.
 */

const WIDTHS = [360, 390, 768, 1024, 1280, 1440, 1920] as const;

async function cumulativeLayoutShift(page: Page): Promise<number> {
  return page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        let total = 0;
        new PerformanceObserver((list) => {
          for (const entry of list.getEntries() as (PerformanceEntry & {
            value: number;
            hadRecentInput: boolean;
          })[])
            if (!entry.hadRecentInput) total += entry.value;
        }).observe({ type: "layout-shift", buffered: true });
        setTimeout(() => resolve(total), 1500);
      }),
  );
}

test.describe("landing page", () => {
  test("leads with Start free and keeps a primary action at every scroll position", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/en", { waitUntil: "networkidle" });
    await expect(page.locator("h1")).toHaveCount(1);
    const hero = page.locator("#pk-hero-cta");
    await expect(hero.getByRole("link").first()).toHaveAttribute(
      "href",
      "/en/sign-in",
    );
    const header = page.locator("header").first();
    await expect(header.getByRole("link", { name: /sign in/i })).toBeVisible();
    await page.locator("#pk-landing-faq").scrollIntoViewIfNeeded();
    await expect(
      header.getByRole("link", { name: "Start free", exact: true }),
    ).toBeVisible();
  });

  test("never shows an empty state, cents, or two footers", async ({
    page,
  }) => {
    await page.goto("/en", { waitUntil: "networkidle" });
    const text = (await page.locator("main").textContent()) ?? "";
    expect(text).not.toMatch(/No resources are published yet|Nothing matches/);
    expect(text).not.toMatch(/\$\d+\.00/);
    await expect(page.getByRole("contentinfo")).toHaveCount(1);
    await expect(page.locator("[data-legal-footer]")).toHaveCount(1);
    // With listings, the directory tile links to a non-empty count.
    for (const link of await page
      .locator('#pk-landing-features a[href="/en/search"]')
      .all())
      await expect(link).toContainText(/[1-9]/);
  });

  test("lets a visitor answer a question before signing in", async ({
    page,
  }) => {
    await page.goto("/en", { waitUntil: "networkidle" });
    const panel = page.locator("#pk-landing-try [role=tabpanel]:visible");
    const submit = panel.getByRole("button", { name: "Continue to practice" });
    const field = panel.getByRole("textbox");
    // Distance from the answer field to the action, immune to scrolling.
    const gap = async () =>
      ((await submit.boundingBox())?.y ?? 0) -
      ((await field.boundingBox())?.y ?? 0);
    const before = await gap();
    await submit.click();
    await expect(panel.getByText("Write an answer first.")).toBeVisible();
    // P1-4: the reserved error line keeps the action where it was.
    expect(await gap()).toBe(before);
    await panel.getByRole("textbox").fill("A hash map in one pass.");
    await submit.click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText("scored report");
    const stored = await page.evaluate(() =>
      window.localStorage.getItem("prepkit.anon.v1.interviewDraft"),
    );
    expect(stored).toContain("A hash map in one pass.");
  });

  test("checks an answer instantly in the browser and quotes the visitor's own words", async ({
    page,
  }) => {
    await page.goto("/en", { waitUntil: "networkidle" });
    const answer =
      "I'd use a hash map in one pass, so it's O(n). An empty array returns nothing. I'd test it with a small example.";
    const sent: string[] = [];
    page.on("request", (request) => {
      const body = request.postData() ?? "";
      if (request.url().includes("hash") || body.includes("hash map"))
        sent.push(request.url());
    });
    const panel = page.locator("#pk-landing-try [role=tabpanel]:visible");
    await panel.getByRole("textbox").fill(answer);
    await panel.getByRole("button", { name: "Check my answer" }).click();
    const result = panel.locator("[data-answer-check]");
    await expect(result).toBeVisible();
    await expect(
      result.getByRole("heading", { name: "What your answer covers" }),
    ).toBeFocused();
    await expect(result).toContainText("Found: 4 of 4");
    await expect(result).toContainText("not an AI grade");
    const quotes = await result.locator("blockquote").allTextContents();
    expect(quotes.length).toBeGreaterThan(0);
    for (const quote of quotes) expect(answer).toContain(quote);
    // Nothing left the browser and nothing was kept.
    expect(sent).toEqual([]);
    expect(
      await page.evaluate(() =>
        window.localStorage.getItem("prepkit.anon.v1.interviewDraft"),
      ),
    ).toBeNull();
    // Editing retires the result; the full AI path still starts from here.
    await panel.getByRole("textbox").fill(`${answer} More.`);
    await expect(result).toHaveCount(0);
    await panel.getByRole("button", { name: "Continue to practice" }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
  });

  test("opens and closes FAQ answers with the keyboard", async ({ page }) => {
    await page.goto("/en", { waitUntil: "networkidle" });
    // Prompt 64 P0-2: native disclosures; Enter toggles the summary.
    const second = page.locator("#pk-landing-faq details").nth(1);
    await second.locator("summary").focus();
    await page.keyboard.press("Enter");
    await expect(second).toHaveAttribute("open", "");
    await page.keyboard.press("Enter");
    await expect(second).not.toHaveAttribute("open", "");
  });

  for (const locale of ["en", "ar"] as const)
    test(`has no horizontal scroll at any width in ${locale}`, async ({
      page,
    }) => {
      for (const width of WIDTHS) {
        await page.setViewportSize({ width, height: 900 });
        await page.goto(`/${locale}`, { waitUntil: "networkidle" });
        const overflow = await page.evaluate(
          () =>
            document.documentElement.scrollWidth -
            document.documentElement.clientWidth,
        );
        expect(overflow, `${locale} at ${width}px`).toBeLessThanOrEqual(0);
      }
    });

  for (const scheme of ["light", "dark"] as const)
    for (const locale of ["en", "ar"] as const)
      test(`passes axe with no serious issues in ${locale} ${scheme}`, async ({
        page,
      }) => {
        await page.emulateMedia({
          colorScheme: scheme,
          reducedMotion: "reduce",
        });
        await page.goto(`/${locale}`, { waitUntil: "networkidle" });
        const result = await new AxeBuilder({ page })
          .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
          .analyze();
        const serious = result.violations.filter((violation) =>
          ["serious", "critical"].includes(violation.impact ?? ""),
        );
        expect(
          serious.map(
            (violation) => `${violation.id}: ${violation.nodes.length}`,
          ),
        ).toEqual([]);
      });
});

test.describe("shell fixes", () => {
  test("the wordmark goes home", async ({ page }) => {
    await page.goto("/en/search", { waitUntil: "networkidle" });
    await page
      .locator("header")
      .getByRole("link", { name: /PrepKit/ })
      .first()
      .click();
    await expect(page).toHaveURL(/\/en$/);
  });

  test("search opens from the keyboard on any page", async ({ page }) => {
    await page.goto("/en/faq", { waitUntil: "networkidle" });
    // Retry until the shortcut listener has hydrated.
    await expect(async () => {
      await page.keyboard.press("Control+k");
      await expect(page.getByRole("dialog").getByRole("search")).toBeVisible({
        timeout: 1_000,
      });
    }).toPass();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  test("the search page owns the only search field and keeps the query", async ({
    page,
  }) => {
    await page.goto("/en/search?q=python", { waitUntil: "networkidle" });
    await expect(page.locator("header [role=search]")).toHaveCount(0);
    // One visible query field; the phone filter form carries the query as
    // a hidden input so applying filters keeps it.
    await expect(
      page.locator("main input[name=q]:not([type=hidden])"),
    ).toHaveValue("python");
    await expect(page.locator("main")).toContainText(
      "No matches yet for “python”",
    );
    await expect(page.locator("main")).not.toContainText("remove a filter");
  });

  test("a single subject filter gets its own heading", async ({ page }) => {
    await page.goto("/en/search?role=frontend-engineer", {
      waitUntil: "networkidle",
    });
    await expect(page.locator("h1")).toHaveText(
      "Frontend engineer interview prep resources",
    );
  });

  test("the 404 page uses the site shell, font and theme", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "dark" });
    const response = await page.goto("/en/does-not-exist", {
      waitUntil: "networkidle",
    });
    expect(response?.status()).toBe(404);
    await expect(page.locator("header")).toHaveCount(1);
    await expect(page.locator("footer")).toHaveCount(1);
    await expect(page.locator("h1")).toHaveCount(1);
    await expect(page.locator("html")).toHaveClass(/dark/);
    const font = await page.evaluate(
      () =>
        getComputedStyle(document.querySelector("h1") as Element).fontFamily,
    );
    // The shell's Inter stack, not the browser's serif default.
    expect(font).toMatch(/^"?Inter/);
    await expect(
      page.getByRole("link", { name: "Back to home" }),
    ).toHaveAttribute("href", "/en");
  });
});

test.describe("sign-in and forms", () => {
  test("sign-in has no layout shift and a full-color primary button", async ({
    page,
  }) => {
    await page.goto("/en/sign-in", { waitUntil: "networkidle" });
    expect(await cumulativeLayoutShift(page)).toBeLessThan(0.05);
    const button = page.getByRole("button", { name: "Send magic link" });
    expect(
      await button.evaluate((node) => getComputedStyle(node).opacity),
    ).toBe("1");
  });

  test("an empty sign-in submit explains itself and focuses the field", async ({
    page,
  }) => {
    await page.goto("/en/sign-in", { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "Send magic link" }).click();
    await expect(page.locator("main").getByRole("alert")).toContainText(
      "Enter a valid email.",
    );
    await expect(page.getByLabel("Email", { exact: true })).toBeFocused();
  });

  test("an empty newsletter submit explains itself", async ({ page }) => {
    await page.goto("/en", { waitUntil: "networkidle" });
    const footer = page.locator("#pk-footer-newsletter");
    await footer.getByRole("button", { name: "Subscribe" }).click();
    await expect(footer.getByRole("alert")).toBeVisible();
    await expect(footer.getByRole("textbox")).toBeFocused();
  });
});
