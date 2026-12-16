import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";

import type { BrowserContext, Page } from "@playwright/test";
import { allowConsoleError, expect, test } from "./support/test";

const seedSecret = process.env.E2E_SEED_SECRET;
const CANARY = "pk57_canary_provider_7f4b1d9c2a6e";

type Catalog = {
  prepkit: {
    practice: {
      keyLabel: string;
      setupFlow: { next: { question: string; settings: string } };
    };
    growth: { badge: { verify: string; passed: string } };
  };
};

function trpc(data: unknown) {
  return JSON.stringify([{ result: { data } }]);
}

async function seedMember(context: BrowserContext, locale: string) {
  expect(seedSecret, "E2E_SEED_SECRET is required for @security").toBeTruthy();
  const response = await context.request.post("/api/test/seed-session", {
    headers: { "x-e2e-seed-secret": seedSecret! },
    data: {
      email: `p57-security-${locale}-${randomUUID()}@example.test`,
    },
  });
  expect(response.ok()).toBe(true);
}

function observe(page: Page) {
  const consoleOutput: string[] = [];
  const network: string[] = [];
  page.on("console", (message) => consoleOutput.push(message.text()));
  page.on("pageerror", (error) => consoleOutput.push(error.message));
  page.on("request", (request) => {
    network.push(
      `${request.method()} ${request.url()} ${request.postData() ?? ""}`,
    );
  });
  return { consoleOutput, network };
}

for (const [locale, direction] of [
  ["en", "ltr"],
  ["ar", "rtl"],
] as const) {
  test(`@security ${locale} BYOK and submission badge stay canary-free`, async ({
    context,
    page,
  }) => {
    test.setTimeout(180_000);
    const catalog = JSON.parse(
      readFileSync(`messages/${locale}.json`, "utf8"),
    ) as Catalog;
    await seedMember(context, locale);
    const evidence = observe(page);

    await page.goto(`/${locale}/member/interviews`);
    // Client-only widget: give its mount a separate bound on a loaded host.
    await expect(page.locator("[data-practice]")).toBeVisible({
      timeout: 60_000,
    });
    await expect(page.locator("html")).toHaveAttribute("dir", direction);
    // Prompt 61 P2.2: the key field belongs to the third setup step.
    await page
      .getByRole("button", {
        name: catalog.prepkit.practice.setupFlow.next.question,
      })
      .click();
    const toKey = page.getByRole("button", {
      name: catalog.prepkit.practice.setupFlow.next.settings,
    });
    await expect(toKey).toBeEnabled({ timeout: 30_000 });
    await toKey.click();
    const key = page.getByRole("textbox", {
      name: catalog.prepkit.practice.keyLabel,
    });
    await expect(key).toHaveAttribute("type", "password");
    await key.fill(CANARY);
    expect(
      await page.evaluate(() =>
        JSON.stringify({
          local: Object.values(localStorage),
          session: Object.values(sessionStorage),
          cookie: document.cookie,
        }),
      ),
    ).not.toContain(CANARY);
    expect(await page.content()).not.toContain(CANARY);

    const statusToken = `p57-synthetic-status-token-${locale}`;
    await page.route(
      /\/api\/trpc\/submissions\.(?:status|verifyBadge).*/,
      async (route) => {
        if (route.request().url().includes("verifyBadge")) {
          await route.fulfill({
            status: 200,
            contentType: "application/json",
            body: trpc({
              status: "passed",
              verifiedAt: "2026-10-01T12:00:00.000Z",
            }),
          });
          return;
        }
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: trpc({
            status: "approved",
            proposal: {
              title: "Synthetic security submission",
              description: "Deterministic fixture.",
              url: "https://publisher.example.invalid/security",
              publisherName: "Synthetic Publisher",
              type: "resource",
              difficulty: "medium",
              priceModel: "free",
              priceMinor: null,
              currency: null,
              disclosure: null,
              categories: ["algorithms"],
              tags: [],
              roles: [],
              languages: [],
              originalContentConfirmed: true,
            },
            listingKind: "free_with_badge",
            moderatorNotes: null,
            listingSlug: "synthetic-security-submission",
            badgeVerifiedAt: null,
            createdAt: "2026-10-01T12:00:00.000Z",
          }),
        });
      },
    );
    // The recorded submission names a listing that does not exist here, and
    // Next prefetches the link to it.
    allowConsoleError(
      page,
      /status of 404/,
      /\/listings\/synthetic-security-submission\?/,
    );
    await page.goto(`/${locale}/submit/status#token=${statusToken}`);
    await expect(page.locator("html")).toHaveAttribute("dir", direction);
    await page
      .getByRole("button", {
        name: catalog.prepkit.growth.badge.verify,
      })
      .click();
    await expect(page.getByText(/Badge found|عُثر على الشارة/)).toBeVisible();
    const statusNavigation = evidence.network.find(
      (entry) => entry.startsWith("GET ") && entry.includes("/submit/status"),
    );
    expect(statusNavigation).toBeDefined();
    expect(statusNavigation).not.toContain(statusToken);

    expect(evidence.network.join("\n")).not.toContain(CANARY);
    expect(evidence.consoleOutput.join("\n")).not.toContain(CANARY);
    expect(await page.content()).not.toContain(CANARY);

    // PK55-002: every request stays on the application origin.
    const origin = new URL(page.url()).origin;
    const thirdParty = evidence.network
      .map((entry) => entry.split(" ")[1] ?? "")
      .filter((url) => /^https?:/.test(url) && new URL(url).origin !== origin);
    expect(thirdParty).toEqual([]);
  });
}
