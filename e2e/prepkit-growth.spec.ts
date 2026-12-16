import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";

import AxeBuilder from "@axe-core/playwright";
import type { BrowserContext, Page } from "@playwright/test";
import { expect, test } from "./support/test";

import {
  isCancelledFetchPageError,
  isCancelledPrefetchConsole,
  isCancelledRequest,
  isUnloadNoise,
  trackUnload,
} from "./support/diagnostics";

const seedSecret = process.env.E2E_SEED_SECRET;
const databaseUrl = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
type GrowthCatalog = Record<
  "newsletter" | "confirm" | "preferences" | "submit" | "badge",
  Record<string, string>
>;
const fixture = JSON.parse(
  readFileSync("src/test/fixtures/growth/newsletter-and-verifier.json", "utf8"),
) as {
  resend: {
    recipient: string;
    confirmationToken: string;
    manageToken: string;
    headers: { "List-Unsubscribe-Post": string };
  };
  verifier: {
    statusToken: string;
    listingSlug: string;
    verifiedAt: string;
    responses: ["passed", "missing"];
  };
};

function trpc(data: unknown) {
  return JSON.stringify([{ result: { data } }]);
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
    if (!isCancelledRequest(failure)) {
      errors.push(`request: ${request.method()} ${request.url()} ${failure}`);
    }
  });
  return errors;
}

async function axe(page: Page) {
  const result = await new AxeBuilder({ page }).analyze();
  expect(
    result.violations.filter(
      (item) => item.impact === "serious" || item.impact === "critical",
    ),
  ).toEqual([]);
}

async function visit(page: Page, url: string) {
  await page.goto(url, { waitUntil: "networkidle" });
}

async function seedMember(context: BrowserContext, suffix: string) {
  expect(seedSecret, "E2E_SEED_SECRET is required for @growth").toBeTruthy();
  expect(
    databaseUrl,
    "TEST_DATABASE_URL or DATABASE_URL is required for @growth",
  ).toBeTruthy();
  const response = await context.request.post("/api/test/seed-session", {
    headers: { "x-e2e-seed-secret": seedSecret! },
    data: {
      email: `p42-member-${suffix}-${randomUUID()}@example.test`,
    },
  });
  expect(response.ok()).toBe(true);
}

async function installRecordedRoutes(page: Page) {
  let verifierIndex = 0;
  await page.route(/\/api\/trpc\/(?:growth|submissions)\..*/, async (route) => {
    const url = route.request().url();
    let data: unknown;
    if (url.includes("growth.subscribe")) {
      data = { status: "check_inbox" };
    } else if (url.includes("growth.confirm")) {
      data = { status: "confirmed", manageToken: fixture.resend.manageToken };
    } else if (url.includes("growth.manage")) {
      data = {
        status: "confirmed",
        frequency: "weekly",
        maskedEmail: "g***r@example.invalid",
      };
    } else if (url.includes("growth.unsubscribe")) {
      data = {
        status: "unsubscribed",
        frequency: "weekly",
        maskedEmail: null,
      };
    } else if (url.includes("submissions.status")) {
      verifierIndex = 0;
      data = {
        status: "approved",
        proposal: {
          title: "Recorded growth resource",
          description: "Deterministic browser fixture.",
          url: "https://publisher.example.invalid/resource",
          publisherName: "Recorded Publisher",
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
        listingSlug: fixture.verifier.listingSlug,
        badgeVerifiedAt: null,
        createdAt: fixture.verifier.verifiedAt,
      };
    } else if (url.includes("submissions.verifyBadge")) {
      const response = fixture.verifier.responses[Math.min(verifierIndex, 1)];
      verifierIndex += 1;
      data = {
        status: response,
        verifiedAt: response === "passed" ? fixture.verifier.verifiedAt : null,
      };
    } else {
      await route.fallback();
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: trpc(data),
    });
  });
}

test("@growth recorded newsletter, draft handoff and badge journeys", async ({
  context,
  page,
}, testInfo) => {
  test.setTimeout(360_000);
  const catalogs = Object.fromEntries(
    (["en", "ar"] as const).map((locale) => [
      locale,
      JSON.parse(readFileSync(`messages/${locale}.json`, "utf8")) as {
        prepkit: { growth: GrowthCatalog };
      },
    ]),
  );
  const errors = watch(page);
  await context.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: async () => undefined },
    });
    Object.defineProperty(window, "IntersectionObserver", {
      configurable: true,
      value: class {
        readonly root = null;
        readonly rootMargin = "0px";
        readonly thresholds = [0];
        disconnect() {}
        observe() {}
        takeRecords() {
          return [];
        }
        unobserve() {}
      },
    });
  });
  await installRecordedRoutes(page);

  for (const [locale, direction] of [
    ["en", "ltr"],
    ["ar", "rtl"],
  ] as const) {
    await context.clearCookies();
    const growth = catalogs[locale]!.prepkit.growth;

    await visit(page, `/${locale}/newsletter`);
    await expect(page.locator("html")).toHaveAttribute("dir", direction);
    const email = page.getByLabel(growth.newsletter.emailLabel!);
    await email.pressSequentially(fixture.resend.recipient);
    await expect(email).toHaveValue(fixture.resend.recipient);
    await page.getByLabel(growth.newsletter.consent!).check();
    await page.getByRole("button", { name: growth.newsletter.submit! }).click();
    await expect(
      page.getByRole("heading", { name: growth.newsletter.successTitle! }),
    ).toBeVisible();

    await visit(
      page,
      `/${locale}/newsletter/confirm#token=${fixture.resend.confirmationToken}`,
    );
    await expect(page.locator("html")).toHaveAttribute("dir", direction);
    await expect.poll(() => page.url()).toContain("#token=");
    await page.getByRole("button", { name: growth.confirm.button! }).click();
    await expect(
      page.getByRole("heading", { name: growth.confirm.successTitle! }),
    ).toBeVisible();
    await visit(
      page,
      `/${locale}/newsletter/preferences#token=${fixture.resend.manageToken}`,
    );
    await expect(
      page.getByText(growth.preferences.statusConfirmed!),
    ).toBeVisible();
    await page
      .getByRole("button", { name: growth.preferences.unsubscribe! })
      .click();
    await expect(
      page.getByRole("heading", {
        name: growth.preferences.unsubscribedTitle!,
      }),
    ).toBeVisible();

    await visit(page, `/${locale}/submit`);
    await expect(page.locator("html")).toHaveAttribute("dir", direction);
    await page
      .getByLabel(growth.submit.urlLabel!)
      .fill("https://publisher.example.invalid/resource");
    await page.getByLabel(growth.submit.titleLabel!).fill("Recorded draft");
    await page.getByLabel(growth.submit.typeLabel!).selectOption({ index: 1 });
    await page
      .getByLabel(growth.submit.descriptionLabel!)
      .fill("Recorded draft description.");
    await page
      .getByLabel(growth.submit.publisherLabel!)
      .fill("Recorded Publisher");
    await page.getByLabel(growth.submit.originalLabel!).check();
    await page
      .getByLabel(growth.submit.emailLabel!)
      .fill(fixture.resend.recipient);
    await page
      .getByRole("link", { name: growth.submit.signInInstead! })
      .click();
    await expect(page).toHaveURL(new RegExp(`/${locale}/sign-in`));
    await page.waitForLoadState("networkidle");
    await seedMember(context, `${locale}-${testInfo.project.name}`);
    await visit(page, `/${locale}/submit`);
    await expect(page.getByText(growth.submit.draftRestored!)).toBeVisible();
    await expect(page.getByLabel(growth.submit.titleLabel!)).toHaveValue(
      "Recorded draft",
    );
    await expect(page.getByText(growth.submit.signedInAs!)).toBeVisible();

    await visit(
      page,
      `/${locale}/submit/status#token=${fixture.verifier.statusToken}`,
    );
    await expect(page.getByText("Recorded growth resource")).toBeVisible();
    const snippets = page.locator("textarea[readonly]");
    await expect(snippets).toHaveCount(2);
    for (const snippet of await snippets.all()) {
      await expect(snippet).toHaveValue(/data-prepkit-badge/);
      await expect(snippet).not.toHaveValue(/nofollow/i);
    }
    await page
      .getByRole("button", { name: growth.badge.copy! })
      .first()
      .click();
    await expect(
      page.getByRole("button", { name: growth.badge.copied! }),
    ).toBeVisible();
    await page.getByRole("button", { name: growth.badge.verify! }).click();
    await expect(
      page.getByText(growth.badge.passed!.split("{date}")[0]!, {
        exact: false,
      }),
    ).toBeVisible();
    await page.getByRole("button", { name: growth.badge.verify! }).click();
    await expect(page.getByText(growth.badge.missing!)).toBeVisible();

    await axe(page);
  }

  expect(fixture.resend.headers["List-Unsubscribe-Post"]).toBe(
    "List-Unsubscribe=One-Click",
  );
  expect(errors).toEqual([]);
});
