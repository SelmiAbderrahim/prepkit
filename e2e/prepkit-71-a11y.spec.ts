import { randomUUID } from "node:crypto";

import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";

import { expect, test } from "./support/test";

/**
 * Prompt 71 Tests: axe (WCAG 2.1 AA) with zero serious or critical
 * violations on the help index, a help topic and the legal notice, in `en`
 * and `ar`, for a signed-in member. Accounts come from the e2e seed route.
 */
const seedSecret = process.env.E2E_SEED_SECRET;
const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];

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

for (const locale of ["en", "ar"] as const) {
  test(`@prepkit-71 @a11y ${locale} help and legal pages`, async ({
    page,
    context,
  }) => {
    test.setTimeout(240_000);
    expect(seedSecret, "E2E_SEED_SECRET is required").toBeTruthy();
    const seeded = await context.request.post("/api/test/seed-session", {
      headers: { "x-e2e-seed-secret": seedSecret as string },
      data: {
        email: `p71-a11y-${randomUUID().slice(0, 8)}@example.test`,
      },
    });
    expect(seeded.ok()).toBe(true);

    for (const path of [
      `/${locale}/help`,
      `/${locale}/help/let-the-app-guide-you`,
      `/${locale}/legal/legal-notice`,
    ]) {
      const response = await page.goto(path);
      await page.waitForLoadState("networkidle");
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
