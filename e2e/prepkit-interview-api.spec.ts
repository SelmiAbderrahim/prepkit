import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import AxeBuilder from "@axe-core/playwright";
import { type Page, devices } from "@playwright/test";
import postgres from "postgres";
import {
  generateInterviewReport,
  streamInterviewTurn,
} from "../src/lib/prepkit/interview-browser";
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
const testKey = `sk-or-v1-${"synthetic-playwright-28".repeat(2)}`;

// The practice widget is client-only: the server sends a loading line and the
// widget mounts after its chunk loads. On a loaded host that can take longer
// than one assertion's wait, so give the mount its own bound. Everything after
// it keeps the normal assertion timeout.
async function practiceMounted(page: Page) {
  await expect(page.locator("[data-practice]")).toBeVisible({
    timeout: 60_000,
  });
}

function projectDevice(project: string) {
  if (project === "mobile") return devices["iPhone 15"];
  return project === "webkit"
    ? devices["Desktop Safari"]
    : devices["Desktop Chrome"];
}

for (const [locale, question] of [
  ["en", "What trade-off would you validate next?"],
  ["ar", "ما المقايضة التالية التي ستتحقق منها؟"],
] as const) {
  test(`@prepkit-interview @prepkit-interviewer @prompt54 @a11y @smoke ${locale} completes a stub interview and localizes policy API context`, async ({
    browser,
  }, testInfo) => {
    test.setTimeout(240_000);
    expect(seedSecret, "E2E_SEED_SECRET is required").toBeTruthy();
    expect(
      databaseUrl,
      "TEST_DATABASE_URL or DATABASE_URL is required",
    ).toBeTruthy();

    const report = {
      correctness: {
        status: "not_assessed",
        score: null,
        evidence: [],
        tips: [],
      },
      communication: {
        status: "not_assessed",
        score: null,
        evidence: [],
        tips: [],
      },
      tradeoffs: {
        status: "not_assessed",
        score: null,
        evidence: [],
        tips: [],
      },
      ai_fluency: {
        status: "not_assessed",
        score: null,
        evidence: [],
        tips: [],
      },
      notAssessed: ["correctness", "communication", "tradeoffs", "ai_fluency"],
    };
    const stub = createServer(async (req, res) => {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(Buffer.from(chunk));
      const body = JSON.parse(Buffer.concat(chunks).toString()) as {
        stream?: boolean;
      };
      if (body.stream) {
        res.writeHead(200, { "content-type": "text/event-stream" });
        res.end(
          `data: ${JSON.stringify({ id: "recorded", object: "chat.completion.chunk", created: 0, model: "recorded/text", choices: [{ index: 0, delta: { content: question }, finish_reason: "stop" }] })}\n\ndata: [DONE]\n\n`,
        );
      } else {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(
          JSON.stringify({
            id: "report",
            object: "chat.completion",
            created: 0,
            model: "recorded/text",
            choices: [
              {
                index: 0,
                message: { role: "assistant", content: JSON.stringify(report) },
                finish_reason: "stop",
              },
            ],
            usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
          }),
        );
      }
    });
    stub.listen(0, "127.0.0.1");
    await once(stub, "listening");
    const address = stub.address();
    expect(address && typeof address === "object").toBeTruthy();
    const realFetch = globalThis.fetch;
    Object.defineProperty(globalThis, "window", {
      value: {},
      configurable: true,
    });
    globalThis.fetch = async (url, init) => {
      expect(String(url)).toBe("https://openrouter.ai/api/v1/chat/completions");
      expect(init?.redirect).toBe("error");
      return realFetch(
        `http://127.0.0.1:${(address as { port: number }).port}/chat/completions`,
        init,
      );
    };
    try {
      const answer = `${locale} synthetic member answer`;
      const streamed = await streamInterviewTurn({
        providerKey: testKey,
        model: "recorded/text",
        system: `language=${locale}`,
        transcript: [],
        content: answer,
      });
      expect(streamed).toBe(question);
      await expect(
        generateInterviewReport({
          providerKey: testKey,
          model: "recorded/text",
          system: `language=${locale}`,
          transcript: [],
        }),
      ).resolves.toMatchObject({ correctness: { status: "not_assessed" } });
    } finally {
      globalThis.fetch = realFetch;
      Reflect.deleteProperty(globalThis, "window");
      stub.close();
    }

    const context = await browser.newContext({
      ...projectDevice(testInfo.project.name),
      locale: locale === "ar" ? "ar-SA" : "en-US",
      colorScheme: locale === "ar" ? "dark" : "light",
      reducedMotion: "reduce",
      extraHTTPHeaders: {
        "x-forwarded-for": `10.36.${testInfo.project.name.length}.${locale === "ar" ? 2 : 1}`,
      },
    });
    const seed = await context.request.post("/api/test/seed-session", {
      headers: { "x-e2e-seed-secret": seedSecret! },
      data: {
        email: `prepkit-interview-${testInfo.project.name}-${locale}-${randomUUID()}@example.test`,
      },
    });
    expect(seed.ok()).toBe(true);
    const userId = ((await seed.json()) as { user: { id: string } }).user.id;
    const sql = postgres(databaseUrl!, { max: 1, prepare: false });
    const sessionId = randomUUID();
    const companyId = randomUUID();
    const attemptId = randomUUID();
    const streamedQuestion =
      locale === "ar"
        ? "ما القيد الذي ستقيسه أولًا؟"
        : "Which constraint would you measure first?";
    try {
      await sql`insert into prepkit_companies
        (id,slug,name,allows_ai,ai_policy_notes,policy_source_url,source_published_at,verified_at,verification_status,status)
        values (${companyId},${`interview-e2e-${locale}-${companyId}`},'Synthetic company','unknown','Synthetic policy fixture','https://example.invalid/policy','2026-01-01','2026-01-01','verified','approved')`;
      await sql`insert into prepkit_interview_sessions
        (id,user_id,request_id,request_hash,mode,persona,language,company_id,provider,model)
        values (${sessionId},${userId},${randomUUID()},'synthetic-e2e','technical','neutral',${locale},${companyId},'openrouter','recorded/text')`;
      const input = encodeURIComponent(JSON.stringify({ sessionId }));
      const read = await context.request.get(
        `/api/trpc/interview.read?input=${input}`,
        { headers: { "accept-language": locale } },
      );
      expect(read.ok()).toBe(true);
      const body = await read.json();
      const readData = body.result.data.json ?? body.result.data;
      expect(readData.companyPolicy.allowsAI).toBe("unknown");
      expect(readData.disclosureKey).toBe(
        "prepkit.companies.policy.confirmWithRecruiter",
      );

      // Add a deterministic server transcript for the browser
      // resume/privacy/accessibility contract.
      await sql`insert into prepkit_interview_attempts
        (id,session_id,request_id,content,status,created_at,expires_at,accepted_at)
        values (${attemptId},${sessionId},${randomUUID()},'Synthetic answer','accepted',now(),now() + interval '10 minutes',now())`;
      await sql`insert into prepkit_interview_turns
        (session_id,attempt_id,sequence,role,content,asked_question_fingerprint)
        values
        (${sessionId},${attemptId},0,'user','Synthetic answer',null),
        (${sessionId},${attemptId},1,'assistant',${question},${"0".repeat(64)})`;

      const page = await context.newPage();
      const diagnostics: string[] = [];
      const errorResponses: { status: number; url: string }[] = [];
      const requestUrls: string[] = [];
      trackUnload(page);
      page.on("console", (message) => {
        if (message.type() !== "error") return;
        if (isCancelledPrefetchConsole(message.text())) return;
        if (isUnloadNoise(page, message.text())) return;
        diagnostics.push(message.text());
      });
      page.on("pageerror", (error) => {
        if (isCancelledFetchPageError(error.message)) return;
        if (isUnloadNoise(page, error.message)) return;
        diagnostics.push(error.message);
      });
      page.on("requestfailed", (request) => {
        const failure = request.failure()?.errorText ?? "failed";
        if (isCancelledRequest(failure)) return;
        diagnostics.push(`${request.method()} ${request.url()} ${failure}`);
      });
      page.on("request", (request) => requestUrls.push(request.url()));
      page.on("response", (response) => {
        if (response.status() >= 400)
          errorResponses.push({
            status: response.status(),
            url: response.url(),
          });
      });
      await page.route(
        "https://openrouter.ai/api/v1/chat/completions",
        async (route) => {
          const input = route.request().postDataJSON() as { stream?: boolean };
          if (input.stream) {
            await route.fulfill({
              status: 200,
              contentType: "text/event-stream",
              body: `data: ${JSON.stringify({ id: "recorded-browser", object: "chat.completion.chunk", created: 0, model: "recorded/text", choices: [{ index: 0, delta: { content: streamedQuestion }, finish_reason: "stop" }] })}\n\ndata: [DONE]\n\n`,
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
                    content: JSON.stringify(report),
                  },
                  finish_reason: "stop",
                },
              ],
              usage: {
                prompt_tokens: 1,
                completion_tokens: 1,
                total_tokens: 2,
              },
            }),
          });
        },
      );
      await page.goto(`/${locale}/member/interviews?session=${sessionId}`);
      await practiceMounted(page);
      await expect(page.locator("html")).toHaveAttribute(
        "dir",
        locale === "ar" ? "rtl" : "ltr",
      );
      await expect(page.getByRole("log")).toContainText(question);
      await expect(page.getByRole("log")).toHaveAttribute("aria-live", "off");
      await expect(page.getByRole("timer")).toHaveAttribute("aria-live", "off");
      await expect(page.getByText("Synthetic company")).toBeVisible();
      const secret = page.locator("#practice-secret");
      await expect(secret).toHaveAttribute("type", "password");
      await page.keyboard.press("Tab");
      await secret.focus();
      await page.keyboard.insertText(testKey);
      const answer = page.locator("#practice-answer");
      await answer.focus();
      await page.keyboard.insertText("Draft survives navigation and refresh");
      await page.goto(`/${locale}/member/settings`);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await page.goto(`/${locale}/member/interviews?session=${sessionId}`);
      await practiceMounted(page);
      await expect(answer).toHaveValue("Draft survives navigation and refresh");

      expect(
        JSON.stringify(
          await page.evaluate(() => ({
            local: Object.values(localStorage),
            session: Object.values(sessionStorage),
            cookie: document.cookie,
            href: location.href,
          })),
        ),
      ).not.toContain(testKey);
      expect(requestUrls.join("\n")).not.toContain(testKey);
      await page.reload();
      await expect(secret).toHaveValue("");
      await expect(page.getByRole("log")).toContainText(question);
      await expect(answer).toHaveValue("Draft survives navigation and refresh");
      await secret.focus();
      await page.keyboard.insertText(testKey);
      let completeStarted!: () => void;
      const sawComplete = new Promise<void>((resolve) => {
        completeStarted = resolve;
      });
      let allowComplete!: () => void;
      const completeGate = new Promise<void>((resolve) => {
        allowComplete = resolve;
      });
      await page.route(/\/api\/trpc\/interview\.complete.*/, async (route) => {
        completeStarted();
        await completeGate;
        await route.continue();
      });
      await answer.focus();
      await page.keyboard.press("Control+Enter");
      await sawComplete;
      const announcement = page.locator(
        '[aria-live="polite"][aria-atomic="true"]',
      );
      await expect(announcement).toHaveText(streamedQuestion);
      // Prompt 61 P2.8 added a second polite status (the key-test outcome);
      // assert the practice phase status itself.
      await expect(
        page.getByRole("status").filter({ hasText: /Saving|جارٍ حفظ/i }),
      ).toHaveCount(1);
      allowComplete();
      await expect(page.getByRole("log")).toContainText(streamedQuestion);
      await expect(announcement).toHaveText("");
      await page.unroute(/\/api\/trpc\/interview\.complete.*/);
      await expect(
        page.getByRole("button", { name: /finish|إنهاء/i }),
      ).toBeEnabled();

      await page.reload();
      await expect(secret).toHaveValue("");
      await expect(page.getByRole("log")).toContainText(streamedQuestion);

      const axe = await new AxeBuilder({ page }).analyze();
      expect(
        axe.violations.filter(
          (violation) =>
            violation.impact === "serious" || violation.impact === "critical",
        ),
      ).toEqual([]);

      await secret.focus();
      await page.keyboard.insertText(testKey);
      const finish = page.getByRole("button", { name: /finish|إنهاء/i });
      await expect(finish).toBeEnabled();
      await finish.focus();
      await page.keyboard.press("Enter");
      await expect(
        page.getByRole("heading", { name: /not assessed|لم يُقيّم/i }).first(),
      ).toBeVisible();
      const rubric = page.getByRole("table");
      await expect(rubric).toBeVisible();
      await expect(rubric.getByRole("columnheader")).toHaveCount(2);
      await expect(rubric.getByRole("rowheader")).toHaveCount(4);
      await expect(rubric.getByRole("row")).toHaveCount(5);
      const download = page.waitForEvent("download");
      const exportButton = page.getByRole("button", { name: /export|تصدير/i });
      await exportButton.focus();
      await page.keyboard.press("Enter");
      expect((await download).suggestedFilename()).toBe("prepkit-practice.md");
      expect(errorResponses).toEqual([]);
      expect(diagnostics).toEqual([]);
    } finally {
      await sql`delete from prepkit_interview_sessions where id=${sessionId}`;
      await sql`delete from prepkit_companies where id=${companyId}`;
      await sql.end({ timeout: 5 });
      await context.close();
    }
  });
}
