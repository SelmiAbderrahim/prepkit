import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { knownMagicLinkToken } from "./magic-link";

import { type Page, devices } from "@playwright/test";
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
 * Prompt 58: the shortest visitor path, start to finish, in one fresh browser
 * profile. Arrive on a programmatic page as if from a search result, read the
 * front-loaded answer, open a listing, save it as a guest, sign in with a
 * real magic link only when choosing to keep it, practise with a synthetic
 * key against a recorded provider response, and read the report.
 *
 * Nothing may ask for sign-in, a provider key before that step
 * needs it. Each run records its actionable step count and elapsed
 * interaction time as evidence; there is no pass target for either.
 *
 * The default case seeds the practice session row, because creating one
 * through the form makes the server read the public OpenRouter model list.
 * The `@live-catalog` case clicks the real form instead and is run once as a
 * drill, outside the three consecutive passes.
 */

const databaseUrl = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
const evidenceDir =
  process.env.PREPKIT_VISITOR_PATH_OUT ??
  path.join("playwright-report", "prepkit-certification", "visitor-path");
const testKey = `sk-or-v1-${"synthetic-visitor-path-58".repeat(2)}`;
const PROVIDER_URL = "https://openrouter.ai/api/v1/chat/completions";

type Locale = "en" | "ar";
type Catalog = {
  prepkit: {
    account: {
      signIn: { emailLabel: string; submit: string };
      verify: { continue: string };
      sent: { title: string };
    };
    detail: {
      actions: {
        label: string;
        favorite: { local: string };
        sync: { action: string; done: string };
      };
    };
    practice: {
      start: string;
      send: string;
      finish: string;
      setupFlow: { next: { question: string; settings: string } };
      wizard: { nextReview: string };
    };
  };
};

function catalog(locale: Locale) {
  return JSON.parse(readFileSync(`messages/${locale}.json`, "utf8")) as Catalog;
}

/**
 * One documentation-range client address per case, so no sign-in budget is
 * shared with another test. PrepKit's limiter (five links in five minutes)
 * reads `X-Real-IP` at the single trusted hop, as nginx sets it; better-auth's
 * built-in limiter (five magic-link calls a minute) reads `X-Forwarded-For`.
 */
function clientHeaders(project: string, locale: Locale, variant: string) {
  const offset =
    ["chromium", "webkit", "mobile"].indexOf(project) * 4 +
    (locale === "ar" ? 2 : 0) +
    (variant === "live-catalog" ? 1 : 0);
  const address = `203.0.113.${10 + offset}`;
  return { "x-real-ip": address, "x-forwarded-for": address };
}

function device(project: string) {
  if (project === "mobile") return devices["iPhone 15"];
  return project === "webkit"
    ? devices["Desktop Safari"]
    : devices["Desktop Chrome"];
}

function watch(page: Page) {
  const diagnostics: string[] = [];
  const requests: { url: string; body: string }[] = [];
  trackUnload(page);
  page.on("console", (message) => {
    if (message.type() !== "error") return;
    // WebKit reports a cancelled speculative RSC fetch as "Load failed" when
    // a link click wins the race; Next then does a normal navigation. The
    // directory suite classifies the same message as an expected cancel.
    if (isCancelledPrefetchConsole(message.text())) return;
    if (isUnloadNoise(page, message.text())) return;
    diagnostics.push(`console: ${message.text()}`);
  });
  page.on("pageerror", (error) => {
    if (isCancelledFetchPageError(error.message)) return;
    if (isUnloadNoise(page, error.message)) return;
    diagnostics.push(`page: ${error.message}`);
  });
  page.on("requestfailed", (request) => {
    const failure = request.failure()?.errorText ?? "failed";
    // Next cancels speculative RSC prefetches when a real navigation wins.
    if (isCancelledRequest(failure)) return;
    diagnostics.push(
      `request: ${request.method()} ${request.url()} ${failure}`,
    );
  });
  page.on("request", (request) =>
    requests.push({ url: request.url(), body: request.postData() ?? "" }),
  );
  return { diagnostics, requests };
}

const question: Record<Locale, string> = {
  en: "Which constraint would you measure first?",
  ar: "ما القيد الذي ستقيسه أولًا؟",
};

function recordedReport() {
  const dimension = {
    status: "not_assessed",
    score: null,
    evidence: [],
    tips: [],
  };
  return {
    correctness: dimension,
    communication: dimension,
    tradeoffs: dimension,
    ai_fluency: dimension,
    notAssessed: ["correctness", "communication", "tradeoffs", "ai_fluency"],
  };
}

async function visitorPath(
  page: Page,
  locale: Locale,
  project: string,
  variant: "seeded-session" | "live-catalog",
) {
  expect(databaseUrl, "TEST_DATABASE_URL or DATABASE_URL").toBeTruthy();
  const messages = catalog(locale).prepkit;
  const sql = postgres(databaseUrl ?? "", { max: 1, prepare: false });
  const { diagnostics, requests } = watch(page);
  const origin = new URL(test.info().project.use.baseURL ?? "").origin;
  const steps: string[] = [];
  const act = async (label: string, action: () => Promise<unknown>) => {
    steps.push(label);
    await action();
  };
  const keyField = page.locator("#practice-secret");
  const email = `p58-visitor-${project}-${locale}-${randomUUID()}@example.test`;
  const listingPath = `/${locale}/listings/p32-directory-listing-0`;
  let sessionId: string | null = null;
  let providerAuthorization: string | undefined;
  const providerCalls: string[] = [];

  await page.route(PROVIDER_URL, async (route) => {
    providerAuthorization = route.request().headers().authorization;
    const input = route.request().postDataJSON() as { stream?: boolean };
    providerCalls.push(input.stream ? "stream" : "report");
    if (input.stream) {
      await route.fulfill({
        status: 200,
        contentType: "text/event-stream",
        body: `data: ${JSON.stringify({ id: "recorded", object: "chat.completion.chunk", created: 0, model: "recorded/text", choices: [{ index: 0, delta: { content: question[locale] }, finish_reason: "stop" }] })}\n\ndata: [DONE]\n\n`,
      });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        id: "recorded-report",
        object: "chat.completion",
        created: 0,
        model: "recorded/text",
        choices: [
          {
            index: 0,
            message: {
              role: "assistant",
              content: JSON.stringify(recordedReport()),
            },
            finish_reason: "stop",
          },
        ],
        usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
      }),
    });
  });

  const startedAt = Date.now();
  try {
    // Entry: a programmatic page, opened the way a search result opens it.
    const landing = await page.goto(`/${locale}/best/p32-directory-best`, {
      referer: "https://www.google.com/",
    });
    expect(landing?.status()).toBe(200);
    expect(new URL(page.url()).pathname).toBe(
      `/${locale}/best/p32-directory-best`,
    );
    await expect(page.locator("html")).toHaveAttribute(
      "dir",
      locale === "ar" ? "rtl" : "ltr",
    );
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    const answer = page.locator("[data-directory-answer]");
    await expect(answer).toBeVisible();
    const answerBox = await answer.boundingBox();
    // Front-loaded: the direct answer starts inside the first screen.
    expect(answerBox?.y ?? Number.POSITIVE_INFINITY).toBeLessThan(
      page.viewportSize()?.height ?? 0,
    );
    await expect(keyField).toHaveCount(0);

    // Click once the page has settled: on a loaded host WebKit sometimes
    // never committed a link click made while the page was still loading
    // (prompt 62 P0-4 owns early clicks), and the case hung for 240 s.
    await page.waitForLoadState("networkidle");
    await act("open a listing from the page", async () => {
      await page.locator(`main a[href="${listingPath}"]`).first().click();
      await page.waitForURL(`**${listingPath}`, { timeout: 60_000 });
    });
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(keyField).toHaveCount(0);

    // The header theme toggle is also a pressed-state button; take Save from
    // the page's own actions group.
    const favorite = page
      .getByRole("group", { name: messages.detail.actions.label })
      .locator("button[aria-pressed]")
      .first();
    await expect(favorite).toBeEnabled();
    await act("save the listing (no account needed)", async () => {
      await favorite.click();
      await expect(favorite).toHaveAttribute("aria-pressed", "true");
    });
    await expect(
      page.getByText(messages.detail.actions.favorite.local),
    ).toBeVisible();
    expect(new URL(page.url()).pathname).toBe(listingPath);

    // Identity is asked for only now, when the visitor chooses to keep it.
    await act("choose to sign in", async () => {
      await page.locator('header a[href*="/sign-in"]').first().click();
      await page.waitForURL("**/sign-in?**");
    });
    expect(new URL(page.url()).searchParams.get("next")).toBe(listingPath);
    await act("type the email address", async () => {
      await page.getByLabel(messages.account.signIn.emailLabel).fill(email);
    });
    await act("ask for the sign-in link", async () => {
      await page
        .getByRole("button", { name: messages.account.signIn.submit })
        .click();
      await expect(
        page.getByRole("heading", { name: messages.account.sent.title }),
      ).toBeVisible();
    });
    await expect(page.getByText(email)).toBeVisible();

    // The emailed link. Production keeps no outbox, so the test swaps in a
    // token it knows.
    const token = await knownMagicLinkToken(sql, email);
    expect(token, "magic-link token row").toBeTruthy();
    await act("open the emailed link", async () => {
      await page.goto(
        `/${locale}/sign-in/verify?token=${token}&next=${encodeURIComponent(listingPath)}`,
        { waitUntil: "commit" },
      );
      await page.waitForURL(`**${listingPath}`);
    });

    // Back on the same listing, signed in, with the guest work offered.
    const sync = page.getByRole("button", {
      name: messages.detail.actions.sync.action,
    });
    await expect(sync).toBeVisible();
    await act("add the saved listing to the account", async () => {
      await sync.click();
      await expect(
        page.getByText(messages.detail.actions.sync.done),
      ).toBeVisible();
    });
    await expect(favorite).toHaveAttribute("aria-pressed", "true");
    const [member] = await sql<{ id: string }[]>`
      select id from users where email = ${email}`;
    expect(member?.id).toBeTruthy();
    const favorites = await sql`
      select 1 from prepkit_favorites where user_id = ${member?.id ?? ""}`;
    expect(favorites).toHaveLength(1);

    await act("open the account", async () => {
      await page.locator(`header a[href="/${locale}/member"]`).first().click();
      await page.waitForURL(`**/${locale}/member`);
    });
    await act("open practice", async () => {
      await page
        .locator(`a[href="/${locale}/member/interviews"]:visible`)
        .first()
        .click();
      await page.waitForURL(`**/${locale}/member/interviews`);
    });
    // Prompt 61 P2.2: Choose question -> Interview settings -> Connect key.
    // The key is asked for in the last step and nowhere earlier.
    await expect(keyField).toBeHidden();
    await act("continue to interview settings", async () => {
      await page
        .getByRole("button", {
          name: messages.practice.setupFlow.next.question,
        })
        .click();
    });
    const toKey = page.getByRole("button", {
      name: messages.practice.setupFlow.next.settings,
    });
    // The eligible model catalog has to load before the key step opens.
    await expect(toKey).toBeEnabled({ timeout: 30_000 });
    await act("continue to the key step", async () => {
      await toKey.click();
    });
    await expect(keyField).toBeVisible();
    await expect(keyField).toHaveAttribute("type", "password");
    // Connect key ends with a review step before Start; without a key the
    // way to it stays closed.
    const toReview = page.getByRole("button", {
      name: messages.practice.wizard.nextReview,
    });
    await expect(toReview).toBeDisabled();
    const start = page.getByRole("button", { name: messages.practice.start });

    if (variant === "seeded-session") {
      sessionId = randomUUID();
      await sql`insert into prepkit_interview_sessions
        (id,user_id,request_id,request_hash,mode,persona,language,company_id,provider,model)
        values (${sessionId},${member?.id ?? ""},${randomUUID()},'p58-visitor-path','technical','neutral',${locale},null,'openrouter','recorded/text')`;
      await page.goto(`/${locale}/member/interviews?session=${sessionId}`);
      await act("enter the provider key", async () => {
        await keyField.fill(testKey);
      });
      // Counted for parity with the form: one press creates the session.
      steps.push("create the practice session (seeded row)");
    } else {
      await act("enter the provider key", async () => {
        await keyField.fill(testKey);
      });
      await act("review the setup", async () => {
        await expect(toReview).toBeEnabled();
        await toReview.click();
      });
      await act("create the practice session", async () => {
        await expect(start).toBeEnabled();
        await start.click();
      });
    }

    const reply = page.locator("#practice-answer");
    await expect(reply).toBeVisible();
    await act("type an answer", async () => {
      await reply.fill("I would measure p95 latency under real load first.");
    });
    await act("send the answer", async () => {
      await page.getByRole("button", { name: messages.practice.send }).click();
      await expect(page.getByRole("log")).toContainText(question[locale]);
    });
    await act("finish and ask for feedback", async () => {
      const finish = page.getByRole("button", {
        name: messages.practice.finish,
      });
      await expect(finish).toBeEnabled();
      await finish.click();
      await expect(page.getByRole("table")).toBeVisible();
    });
    await expect(page.getByRole("table").getByRole("rowheader")).toHaveCount(4);

    expect(new URL(page.url()).origin).toBe(origin);
    const elapsedMs = Date.now() - startedAt;

    // Provider key: sent only to the provider, in the Authorization header.
    expect(providerCalls).toEqual(["stream", "report"]);
    expect(providerAuthorization).toBe(`Bearer ${testKey}`);
    const appTraffic = requests.filter((request) =>
      request.url.startsWith(origin),
    );
    expect(
      appTraffic.filter(
        (request) =>
          request.url.includes(testKey) || request.body.includes(testKey),
      ),
    ).toEqual([]);
    expect(
      requests
        .map((request) => request.url)
        .filter((url) => !url.startsWith(origin) && url !== PROVIDER_URL)
        .filter((url) => /^https?:/.test(url)),
    ).toEqual([]);
    expect(
      await page.evaluate(() =>
        JSON.stringify({
          local: Object.values(localStorage),
          session: Object.values(sessionStorage),
          cookie: document.cookie,
        }),
      ),
    ).not.toContain(testKey);
    expect(diagnostics).toEqual([]);

    mkdirSync(evidenceDir, { recursive: true });
    writeFileSync(
      path.join(evidenceDir, `${project}-${locale}-${variant}.json`),
      `${JSON.stringify(
        {
          project,
          locale,
          variant,
          viewport: page.viewportSize(),
          actionableSteps: steps.length,
          steps,
          elapsedInteractionMs: elapsedMs,
          signInAskedAtStep: steps.indexOf("choose to sign in") + 1,
          keyAskedAtStep: steps.indexOf("enter the provider key") + 1,
        },
        null,
        2,
      )}\n`,
    );
  } finally {
    if (sessionId)
      await sql`delete from prepkit_interview_sessions where id = ${sessionId}`;
    await sql.end({ timeout: 5 });
  }
}

for (const locale of ["en", "ar"] as const) {
  test(`@certification @prepkit-visitor-path ${locale} shortest visitor path from a programmatic page to the report`, async ({
    browser,
  }, testInfo) => {
    test.setTimeout(240_000);
    const context = await browser.newContext({
      ...device(testInfo.project.name),
      locale: locale === "ar" ? "ar-SA" : "en-US",
      reducedMotion: "reduce",
      extraHTTPHeaders: clientHeaders(
        testInfo.project.name,
        locale,
        "seeded-session",
      ),
    });
    try {
      await visitorPath(
        await context.newPage(),
        locale,
        testInfo.project.name,
        "seeded-session",
      );
    } finally {
      await context.close();
    }
  });

  test(`@certification @prepkit-visitor-path @live-catalog ${locale} visitor path creating the session through the form`, async ({
    browser,
  }, testInfo) => {
    test.setTimeout(240_000);
    const context = await browser.newContext({
      ...device(testInfo.project.name),
      locale: locale === "ar" ? "ar-SA" : "en-US",
      reducedMotion: "reduce",
      extraHTTPHeaders: clientHeaders(
        testInfo.project.name,
        locale,
        "live-catalog",
      ),
    });
    try {
      await visitorPath(
        await context.newPage(),
        locale,
        testInfo.project.name,
        "live-catalog",
      );
    } finally {
      await context.close();
    }
  });
}
