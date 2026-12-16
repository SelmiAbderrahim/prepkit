import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";

import AxeBuilder from "@axe-core/playwright";
import {
  type Browser,
  type BrowserContext,
  type Page,
  devices,
} from "@playwright/test";
import { allowConsoleError, expect, test } from "./support/test";

import {
  isCancelledFetchPageError,
  isCancelledPrefetchConsole,
  isCancelledRequest,
  isUnloadNoise,
  trackUnload,
} from "./support/diagnostics";

const seedSecret = process.env.E2E_SEED_SECRET;
const legalSlugs = Object.keys(
  JSON.parse(readFileSync("messages/en.json", "utf8")).prepkit.legal.pages,
) as string[];
const catalog = JSON.parse(readFileSync("messages/en.json", "utf8")) as {
  prepkit: {
    legal: {
      pages: Record<string, { title: string; sections?: { body: string }[] }>;
    };
    member: { privacy: Record<string, string> };
  };
};

type Placement = {
  surface: string;
  path: string;
  slugs: string[];
  disclosures?: string[];
  sourceHref?: string;
  dateFragments?: string[];
};
/** Every surface that must carry its policy links. */
const surfaces = [
  "Every public page",
  "Every member page",
  "Legal/contact/About pages",
  "Magic-link sign-in",
  "Cookie notice",
  "Every newsletter signup",
  "Every newsletter-service email footer",
  "Newsletter issue sponsor",
  "Submission form",
  "Private submission status / badge",
  "BYOK key entry and every practice session",
  "Every company page",
  "Every derived listing/question/roadmap/company",
  "Sponsored listing / search result / detail link",
  "Affiliate link",
  "Account settings/privacy",
  "404",
  "Copyright/takedown form",
  "Machine discovery",
  "Security reporting",
];

const rules: {
  match: RegExp;
  path: string;
  slugs: string[];
  disclosures?: string[];
  sourceHref?: string;
  dateFragments?: string[];
}[] = [
  { match: /^Every public page$/, path: "/en/legal", slugs: legalSlugs },
  {
    match: /^Every member page$/,
    path: "/en/member/privacy",
    slugs: legalSlugs,
  },
  {
    match: /^Legal\/contact\/About pages$/,
    path: "/en/legal/contact",
    slugs: ["contact", "changelog", "privacy"],
  },
  {
    match: /^Magic-link sign-in$/,
    path: "/en/sign-in",
    slugs: ["terms", "privacy"],
  },
  {
    match: /^Cookie notice$/,
    path: "/en/legal/cookies",
    slugs: ["cookies", "do-not-sell"],
  },
  {
    match: /^Every newsletter signup$/,
    path: "/en/newsletter",
    slugs: ["privacy", "newsletter"],
  },
  {
    match: /^Every newsletter-service email footer$/,
    path: "/en/legal/newsletter",
    slugs: ["privacy", "newsletter", "contact"],
  },
  {
    match: /^Newsletter issue sponsor$/,
    path: "/en/legal/sponsorship",
    slugs: ["sponsorship"],
  },
  {
    match: /^Submission form$/,
    path: "/en/submit",
    slugs: ["submissions", "acceptable-use"],
  },
  {
    match: /^Private submission status/,
    path: "/en/submit/status",
    slugs: ["submissions", "acceptable-use"],
  },
  {
    match: /^BYOK key entry/,
    path: "/en/member/interviews",
    slugs: ["byok", "acceptable-use", "ai-policy"],
  },
  {
    match: /^Every company page$/,
    path: "/en/companies/p32-directory-company",
    slugs: ["ai-policy", "trademarks", "takedown"],
    disclosures: [
      catalog.prepkit.legal.pages["ai-policy"]?.sections?.[1]?.body ?? "",
    ],
    sourceHref: "https://fixture.example/company-policy",
    dateFragments: ["Sep 1, 2026", "Aug 1, 2026"],
  },
  {
    match: /^Every derived listing/,
    path: "/en/listings/p32-directory-share-alike",
    slugs: ["attribution", "takedown"],
  },
  {
    match: /^Sponsored listing/,
    path: "/en/listings/p32-directory-listing-0",
    slugs: ["sponsorship"],
  },
  {
    match: /^Affiliate link$/,
    path: "/en/legal/sponsorship",
    slugs: ["sponsorship"],
  },
  {
    match: /^Account settings/,
    path: "/en/member/privacy",
    slugs: ["privacy", "account-data", "do-not-sell", "cookies"],
  },
  {
    match: /^404$/,
    path: "/en/p44-intentional-not-found",
    slugs: ["contact", "privacy", "terms"],
  },
  {
    match: /^Copyright\/takedown form$/,
    path: "/en/legal/takedown",
    slugs: ["contact", "changelog", "privacy"],
  },
  {
    match: /^Machine discovery$/,
    path: "/en/legal",
    slugs: legalSlugs,
  },
  {
    match: /^Security reporting$/,
    path: "/en/legal/security",
    slugs: ["security", "contact"],
  },
];

const placements: Placement[] = surfaces.map((surface) => {
  const rule = rules.find((candidate) => candidate.match.test(surface));
  if (!rule) throw new Error(`No @legal browser rule for surface: ${surface}`);
  return {
    surface,
    path: rule.path,
    slugs: rule.slugs,
    disclosures: rule.disclosures,
    sourceHref: rule.sourceHref,
    dateFragments: rule.dateFragments,
  };
});

function projectDevice(project: string) {
  return project === "mobile"
    ? devices["iPhone 15"]
    : devices["Desktop Chrome"];
}

function watch(page: Page) {
  const errors: string[] = [];
  trackUnload(page);
  // Prompt 70 V.4: this spec accounts for its own expected resource
  // errors below; the shared fixture defers to it for these only.
  allowConsoleError(page, /status of 404/);
  page.on("console", (message) => {
    if (
      message.type() === "error" &&
      !isCancelledPrefetchConsole(message.text()) &&
      !isUnloadNoise(page, message.text())
    )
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

async function axe(page: Page) {
  const result = await new AxeBuilder({ page }).analyze();
  expect(
    result.violations.filter(
      (item) => item.impact === "serious" || item.impact === "critical",
    ),
  ).toEqual([]);
}

async function seed(context: BrowserContext, suffix: string) {
  expect(seedSecret, "E2E_SEED_SECRET is required for @legal").toBeTruthy();
  const email = `p44-${suffix}-${randomUUID()}@example.invalid`;
  const response = await context.request.post("/api/test/seed-session", {
    headers: { "x-e2e-seed-secret": seedSecret! },
    data: { email },
  });
  expect(response.ok()).toBe(true);
  return email;
}

async function keyboardReachable(page: Page, href: string) {
  await page.locator("body").evaluate((body) => {
    body.setAttribute("tabindex", "-1");
    body.focus();
  });
  for (let step = 0; step < 180; step += 1) {
    await page.keyboard.press("Tab");
    const focused = await page.evaluate(() =>
      document.activeElement?.getAttribute("href"),
    );
    if (focused === href) return;
  }
  throw new Error(`Link was not keyboard reachable: ${href}`);
}

async function assertLegalLinks(
  page: Page,
  context: BrowserContext,
  placement: Placement,
) {
  // The server sends the footer groups open and a script closes them on
  // phones, giving each summary a tabindex. A link seen before that would be
  // hidden again, and out of the tab order, by the keyboard check below.
  await expect(
    page.locator(".pk-footer-group > summary:not([tabindex])"),
  ).toHaveCount(0, { timeout: 30_000 });
  for (const slug of placement.slugs) {
    const href = `/en/legal/${slug}`;
    const links = page.locator(`a[href="${href}"]`);
    expect(
      await links.count(),
      `${placement.surface} is missing ${href}`,
    ).toBeGreaterThan(0);
    // The footer keeps secondary policies in a closed "More" disclosure. A
    // visible copy wins; otherwise open the disclosure the way a visitor
    // would, and the link must then be visible.
    // Phones nest it inside a closed footer accordion: open the outermost
    // closed disclosure first.
    for (
      let depth = 0;
      depth < 3 && (await links.filter({ visible: true }).count()) === 0;
      depth += 1
    ) {
      const summary = links
        .first()
        .locator("xpath=ancestor::details[not(@open)][last()]/summary");
      await expect(summary, `${placement.surface}: ${href}`).toBeVisible();
      await summary.click();
    }
    await expect(links.filter({ visible: true }).first()).toBeVisible();
    const response = await context.request.get(href);
    expect(response.status(), `${href} from ${placement.surface}`).toBe(200);
  }
  for (const disclosure of placement.disclosures ?? []) {
    expect(disclosure, `${placement.surface} disclosure fixture`).not.toBe("");
    await expect(
      page.getByText(disclosure, { exact: true }).first(),
    ).toBeVisible();
  }
  if (placement.sourceHref)
    await expect(
      page.locator(`a[href="${placement.sourceHref}"]`),
    ).toBeVisible();
  for (const date of placement.dateFragments ?? [])
    await expect(page.locator("#main-content")).toContainText(date);
  if (placement.slugs[0])
    await keyboardReachable(page, `/en/legal/${placement.slugs[0]}`);
}

async function newContext(
  browser: Browser,
  project: string,
  locale: "en" | "ar" = "en",
  colorScheme: "light" | "dark" = "light",
) {
  return browser.newContext({
    ...projectDevice(project),
    locale: locale === "ar" ? "ar-SA" : "en-US",
    colorScheme,
    reducedMotion: "reduce",
  });
}

test("@legal placement matrix exposes visible, keyboard-reachable 200 legal links", async ({
  browser,
}, testInfo) => {
  test.setTimeout(600_000);
  expect(placements).toHaveLength(surfaces.length);
  const context = await newContext(browser, testInfo.project.name);
  await seed(context, `${testInfo.project.name}-placements`);
  const page = await context.newPage();
  const errors = watch(page);

  for (const placement of placements) {
    const response = await page.goto(placement.path, {
      waitUntil: "domcontentloaded",
    });
    if (placement.surface === "404") expect(response?.status()).toBe(404);
    else expect(response?.status(), placement.surface).toBe(200);
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
    // The practice widget, and with it the notice area holding the BYOK
    // links (prompt 62 P1-10), mounts on the client after its chunk loads;
    // wait for it with the separate 60 s bound TESTING.md asks for.
    if (placement.path.endsWith("/member/interviews")) {
      await expect(page.locator("[data-practice]")).toBeVisible({
        timeout: 60_000,
      });
      await expect(
        page.locator('[data-practice] a[href="/en/legal/byok"]').first(),
      ).toBeVisible();
    }
    await assertLegalLinks(page, context, placement);
  }

  expect(errors).toEqual([
    "console: Failed to load resource: the server responded with a status of 404 (Not Found)",
  ]);
  await context.close();
});

for (const locale of ["en", "ar"] as const) {
  for (const colorScheme of ["light", "dark"] as const) {
    test(`@legal @a11y ${locale} ${colorScheme} renders every legal route`, async ({
      browser,
    }, testInfo) => {
      test.setTimeout(600_000);
      const context = await newContext(
        browser,
        testInfo.project.name,
        locale,
        colorScheme,
      );
      const page = await context.newPage();
      const errors = watch(page);
      for (const slug of legalSlugs) {
        const response = await page.goto(`/${locale}/legal/${slug}`, {
          waitUntil: "domcontentloaded",
        });
        expect(response?.status(), slug).toBe(200);
        await expect(page.locator("html")).toHaveAttribute(
          "dir",
          locale === "ar" ? "rtl" : "ltr",
        );
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
          "href",
          new RegExp(`/${locale}/legal/${slug}$`),
        );
        await expect(
          page.locator('link[rel="alternate"][hreflang]'),
        ).toHaveCount(9);
        // The legal notice adds an Organization block when the operator's
        // entity is configured (prompt 71 P2.3).
        const operatorNotice =
          slug === "legal-notice" &&
          (await page.locator('[data-legal-operator="notice"]').count()) > 0;
        await expect(
          page.locator('script[type="application/ld+json"]'),
        ).toHaveCount(operatorNotice ? 3 : 2);
        await page.keyboard.press("Tab");
        await expect(page.locator('a[href="#main-content"]')).toBeFocused();
        await axe(page);
      }
      expect(errors).toEqual([]);
      await context.close();
    });
  }
}

test("@legal security.txt is valid and no analytics script loads", async ({
  browser,
}, testInfo) => {
  const context = await newContext(browser, testInfo.project.name);
  const page = await context.newPage();
  await page.goto("/en/legal/cookies");
  await expect(
    page.locator(
      'script[src*="googletagmanager"], script[src*="plausible"], script[src*="posthog"], script[src*="analytics"]',
    ),
  ).toHaveCount(0);

  const security = await context.request.get("/.well-known/security.txt");
  expect(security.status()).toBe(200);
  expect(security.headers()["content-type"]).toContain("text/plain");
  const body = await security.text();
  for (const field of [
    "Contact:",
    "Expires:",
    "Canonical:",
    "Policy:",
    "Preferred-Languages:",
  ])
    expect(body).toContain(field);
  const expires = body.match(/^Expires:\s*(.+)$/m)?.[1];
  expect(expires).toBeTruthy();
  expect(Date.parse(expires!)).toBeGreaterThan(
    Date.parse("2026-09-29T00:00:00Z"),
  );
  expect(Date.parse(expires!)).toBeLessThanOrEqual(
    Date.parse("2026-09-29T00:00:00Z") + 366 * 24 * 60 * 60 * 1000,
  );
  await context.close();
});

test("@legal correction is received; account export and deletion remain owned", async ({
  browser,
}, testInfo) => {
  test.setTimeout(180_000);
  const member = await newContext(browser, testInfo.project.name);
  const email = await seed(member, `${testInfo.project.name}-flow`);
  const page = await member.newPage();
  await page.goto("/en/listings/p32-directory-share-alike");
  await page
    .getByRole("button", { name: "Report a problem or suggest an edit" })
    .click();
  await page
    .getByRole("textbox", { name: "Details" })
    .fill("Synthetic correction request for the prompt 44 legal flow.");
  await page.getByRole("button", { name: "Send report" }).click();
  await expect(page.getByText(/moderation queue/)).toBeVisible();

  await page.goto("/en/member/privacy");
  const download = page.waitForEvent("download");
  await page
    .getByRole("button", {
      name: catalog.prepkit.member.privacy.exportAction,
    })
    .click();
  expect((await download).suggestedFilename()).toMatch(
    /^prepkit-account-\d{4}-\d{2}-\d{2}\.json$/,
  );
  await page
    .getByRole("button", {
      name: catalog.prepkit.member.privacy.deleteAction,
    })
    .click();
  await page
    .getByRole("textbox", {
      name: catalog.prepkit.member.privacy.deleteConfirmField,
    })
    .fill(email);
  await page
    .getByRole("button", {
      name: catalog.prepkit.member.privacy.deleteConfirm,
    })
    .click();
  await expect(page).toHaveURL(/\/en\/search$/);
  await page.goto("/en/member/privacy");
  // The deleted session no longer opens member pages. Whether the browser
  // still sends the ended session's cookie (session-expired) or it was
  // already cleared (sign-in) depends on request timing; both send the
  // visitor to re-authenticate with the same return path.
  await expect(page).toHaveURL(
    /\/en\/(?:session-expired|sign-in)\?next=%2Fen%2Fmember%2Fprivacy$/,
  );
  await member.close();
});

// Prompt 71 P2.6: the legal notice. With `E2E_OPERATOR_FACTS=1` the runtime
// was started with the owner-confirmed operator facts and every one must
// render; otherwise the page must promise none of them.
const operatorFacts = process.env.E2E_OPERATOR_FACTS === "1";
for (const locale of ["en", "ar"] as const) {
  test(`@legal ${locale} legal notice renders the operator facts`, async ({
    browser,
  }, testInfo) => {
    const context = await newContext(browser, testInfo.project.name, locale);
    const page = await context.newPage();
    const errors = watch(page);
    const response = await page.goto(`/${locale}/legal/legal-notice`, {
      waitUntil: "domcontentloaded",
    });
    expect(response?.status()).toBe(200);
    await expect(page.locator("html")).toHaveAttribute(
      "dir",
      locale === "ar" ? "rtl" : "ltr",
    );
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      "href",
      new RegExp(`/${locale}/legal/legal-notice$`),
    );
    const notice = page.locator('[data-legal-operator="notice"]');
    if (operatorFacts) {
      await expect(notice).toBeVisible();
      await expect(
        page.locator('[data-legal-operator="defined-terms"]'),
      ).toContainText("Example Studio");
      await expect(notice.locator('bdi[lang="fr"]')).toHaveText(
        "SARL (société à responsabilité limitée)",
      );
      for (const fact of [
        "entity",
        "legalForm",
        "shareCapital",
        "registration",
        "country",
        "address",
        "contactEmail",
        "hosting",
        "hostingRegion",
        "law",
      ])
        await expect(
          notice.locator(`[data-legal-fact="${fact}"]`),
        ).toBeVisible();
      await expect(
        notice.locator('[data-legal-fact="registration"]'),
      ).toContainText("RNE 0000000X");
      await expect(
        notice.locator(
          '[data-legal-fact="contactEmail"] a[href="mailto:support@prepkit.dev"]',
        ),
      ).toBeVisible();
      const capital = new Intl.NumberFormat(locale, {
        style: "currency",
        currency: "TND",
        minimumFractionDigits: 0,
        maximumFractionDigits: 0,
      }).format(15000);
      // Intl spacing (NBSP, narrow NBSP) differs by locale: compare loosely.
      const shown = await notice
        .locator('[data-legal-fact="shareCapital"] dd')
        .textContent();
      expect(shown?.replace(/\s/g, " ")).toBe(capital.replace(/\s/g, " "));
      const ld = await page
        .locator('script[type="application/ld+json"]')
        .allTextContents();
      expect(
        ld.some((block) => block.includes('"legalName":"Example Studio"')),
      ).toBe(true);
    } else {
      await expect(notice).toHaveCount(0);
      await expect(page.locator("main h2")).toHaveCount(0);
    }
    await axe(page);
    expect(errors).toEqual([]);
    await context.close();
  });
}
