import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { knownMagicLinkToken } from "./magic-link";

import {
  type Browser,
  type BrowserContext,
  type Page,
  type TestInfo,
  devices,
} from "@playwright/test";
import postgres from "postgres";
import { allowConsoleError, expect, test } from "./support/test";

import {
  isCancelledFetchPageError,
  isCancelledPrefetchConsole,
  isCancelledRequest,
  isUnloadNoise,
  trackUnload,
} from "./support/diagnostics";

/**
 * Prompt 58: the states of the route/action/state matrix that no other
 * browser suite reaches. Each case drives the real page against the real
 * server and database in English and Arabic:
 *
 * - a sign-in link that is malformed or expired, and the resend cooldown;
 * - a provider failure during practice: draft kept, nothing counted,
 *   retry succeeds;
 * - a guest submission from the code step through every private status
 *   (draft, pending, changes requested, rejected);
 * - deleting one practice session and removing saved items, including one
 *   that is no longer listed;
 * - a rights report from the takedown form, and signing out.
 *
 * Mail is not delivered in a test run. Where a real message would carry a
 * one-time code, the case stores the hash of a code it generated itself, so
 * the page and the server still verify a real code.
 */

const databaseUrl = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
const seedSecret = process.env.E2E_SEED_SECRET;
const PROVIDER_URL = "https://openrouter.ai/api/v1/chat/completions";
const testKey = `sk-or-v1-${"synthetic-state-matrix-58".repeat(2)}`;

type Locale = "en" | "ar";
type Messages = {
  account: {
    signIn: { emailLabel: string; submit: string };
    sent: { title: string; resend: string; resent: string };
    verify: {
      expiredTitle: string;
      invalidTitle: string;
      newLink: string;
    };
    signOut: { confirm: string; doneTitle: string };
  };
  practice: {
    send: string;
    regenerate: string;
    errors: { provider: string };
  };
  growth: {
    submit: Record<
      | "urlLabel"
      | "titleLabel"
      | "typeLabel"
      | "descriptionLabel"
      | "publisherLabel"
      | "originalLabel"
      | "emailLabel"
      | "submit"
      | "verifyTitle"
      | "codeLabel"
      | "verify"
      | "codeInvalid"
      | "backToForm"
      | "sentTitle"
      | "statusLink"
      | "submitAnother"
      | "required",
      string
    >;
    status: Record<
      | "draft"
      | "pending"
      | "rejected"
      | "needsChanges"
      | "edit"
      | "resubmit"
      | "resubmitted",
      string
    >;
  };
  member: {
    dashboard: {
      interviewDelete: string;
      interviewDeleteConfirm: string;
      interviewsEmpty: string;
    };
    privacy: { deleteConfirm: string; cancel: string };
    saved: { remove: string; unavailableItem: string; emptyTitle: string };
  };
  legal: { ui: { copyright: string } };
  detail: {
    actions: {
      report: {
        open: string;
        details: string;
        send: string;
        sent: string;
        reasons: { attribution: string };
      };
    };
  };
};

function messages(locale: Locale): Messages {
  return (
    JSON.parse(readFileSync(`messages/${locale}.json`, "utf8")) as {
      prepkit: Messages;
    }
  ).prepkit;
}

function device(project: string) {
  if (project === "mobile") return devices["iPhone 15"];
  return project === "webkit"
    ? devices["Desktop Safari"]
    : devices["Desktop Chrome"];
}

/**
 * One documentation-range client address per case, so no rate-limit budget
 * is shared with another test (see the visitor-path spec for the two
 * limiters and the headers each one reads).
 */
function clientHeaders(project: string, locale: Locale, slot: number) {
  const offset =
    ["chromium", "webkit", "mobile"].indexOf(project) * 20 +
    slot * 2 +
    (locale === "ar" ? 1 : 0);
  const address = `198.51.100.${10 + offset}`;
  return { "x-real-ip": address, "x-forwarded-for": address };
}

function watch(page: Page, expected: (text: string) => boolean = () => false) {
  const diagnostics: string[] = [];
  const requests: { url: string; body: string }[] = [];
  trackUnload(page);
  // Prompt 70 V.4: this spec accounts for its own expected resource
  // errors below; the shared fixture defers to it for these only.
  allowConsoleError(page, /status of 404/);
  page.on("console", (message) => {
    if (message.type() !== "error") return;
    if (isCancelledPrefetchConsole(message.text())) return;
    if (isUnloadNoise(page, message.text())) return;
    if (expected(message.text())) return;
    diagnostics.push(`console: ${message.text()}`);
  });
  page.on("pageerror", (error) => {
    if (isCancelledFetchPageError(error.message)) return;
    if (isUnloadNoise(page, error.message)) return;
    diagnostics.push(`page: ${error.message}`);
  });
  page.on("requestfailed", (request) => {
    const failure = request.failure()?.errorText ?? "failed";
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

async function open(
  browser: Browser,
  testInfo: TestInfo,
  locale: Locale,
  slot: number,
) {
  return browser.newContext({
    ...device(testInfo.project.name),
    locale: locale === "ar" ? "ar-SA" : "en-US",
    reducedMotion: "reduce",
    extraHTTPHeaders: clientHeaders(testInfo.project.name, locale, slot),
  });
}

async function seed(
  context: BrowserContext,
  sql: postgres.Sql,
  label: string,
  role: "user" | "moderator" = "user",
) {
  expect(seedSecret, "E2E_SEED_SECRET").toBeTruthy();
  const email = `p58-state-${label}-${randomUUID()}@example.test`;
  const response = await context.request.post("/api/test/seed-session", {
    headers: { "x-e2e-seed-secret": seedSecret ?? "" },
    data: { email, prepkitRole: role },
  });
  expect(response.ok()).toBe(true);
  const [member] = await sql<{ id: string }[]>`
    select id from users where email = ${email}`;
  expect(member?.id).toBeTruthy();
  return { email, id: member?.id ?? "" };
}

function database() {
  expect(databaseUrl, "TEST_DATABASE_URL or DATABASE_URL").toBeTruthy();
  return postgres(databaseUrl ?? "", { max: 1, prepare: false });
}

const sha256 = (value: string) =>
  createHash("sha256").update(value).digest("hex");

for (const locale of ["en", "ar"] as const) {
  const m = messages(locale);

  test(`@certification @prepkit-state-matrix ${locale} sign-in link: malformed, resend cooldown, expired`, async ({
    browser,
  }, testInfo) => {
    test.setTimeout(180_000);
    const sql = database();
    const context = await open(browser, testInfo, locale, 0);
    const page = await context.newPage();
    const { diagnostics } = watch(page);
    // The resend cooldown is a 30 second timer; drive it instead of waiting.
    await page.clock.install();
    const email = `p58-state-link-${testInfo.project.name}-${locale}-${randomUUID()}@example.test`;
    try {
      // A well-formed link that the server never issued.
      await page.goto(`/${locale}/sign-in/verify?token=${"q".repeat(32)}`);
      await expect(
        page.getByRole("heading", { name: m.account.verify.invalidTitle }),
      ).toBeVisible();
      await expect(
        page.getByRole("link", { name: m.account.verify.newLink }),
      ).toHaveAttribute("href", new RegExp(`^/${locale}/sign-in`));

      await page.goto(`/${locale}/sign-in?next=/${locale}/member`);
      await page.getByLabel(m.account.signIn.emailLabel).fill(email);
      await page.getByRole("button", { name: m.account.signIn.submit }).click();
      await expect(
        page.getByRole("heading", { name: m.account.sent.title }),
      ).toBeVisible();
      await expect(page.getByText(email)).toBeVisible();

      // Resend is locked for the cooldown, then sends exactly one more link.
      const resend = page.locator("main button").first();
      await expect(resend).toBeDisabled();
      await page.clock.fastForward(31_000);
      await expect(resend).toBeEnabled();
      await expect(resend).toHaveText(m.account.sent.resend);
      await resend.click();
      await expect(page.getByText(m.account.sent.resent)).toBeVisible();
      await expect(resend).toBeDisabled();
      const links = await sql`
        select 1 from verifications where value like ${`%${email}%`}`;
      expect(links).toHaveLength(2);
      const token = await knownMagicLinkToken(sql, email);

      // The link expires; opening it explains why and offers a new one.
      await sql`update verifications set expires_at = now() - interval '1 minute'
        where value like ${`%${email}%`}`;
      await page.goto(
        `/${locale}/sign-in/verify?token=${token}&next=/${locale}/member`,
      );
      await expect(
        page.getByRole("heading", { name: m.account.verify.expiredTitle }),
      ).toBeVisible();
      await page.getByRole("link", { name: m.account.verify.newLink }).click();
      await page.waitForURL(`**/${locale}/sign-in?**`);
      expect(new URL(page.url()).searchParams.get("next")).toBe(
        `/${locale}/member`,
      );
      await expect(page.getByLabel(m.account.signIn.emailLabel)).toBeVisible();
      // Nobody was signed in along the way.
      const sessions = await sql`
        select 1 from sessions s join users u on u.id = s.user_id
         where u.email = ${email}`;
      expect(sessions).toHaveLength(0);
      expect(diagnostics).toEqual([]);
    } finally {
      await sql`delete from verifications where value like ${`%${email}%`}`;
      await sql.end({ timeout: 5 });
      await context.close();
    }
  });

  test(`@certification @prepkit-state-matrix ${locale} practice: provider failure keeps the draft, costs nothing, and recovers`, async ({
    browser,
  }, testInfo) => {
    test.setTimeout(180_000);
    const sql = database();
    const context = await open(browser, testInfo, locale, 1);
    const sessionId = randomUUID();
    try {
      const member = await seed(
        context,
        sql,
        `practice-${testInfo.project.name}-${locale}`,
      );
      await sql`insert into prepkit_interview_sessions
        (id,user_id,request_id,request_hash,mode,persona,language,company_id,provider,model)
        values (${sessionId},${member.id},${randomUUID()},'p58-state-matrix','technical','neutral',${locale},null,'openrouter','recorded/text')`;
      const page = await context.newPage();
      // The browser logs the failed provider response itself.
      const { diagnostics, requests } = watch(page, (text) =>
        /\b503\b|Service Unavailable/.test(text),
      );
      const origin = new URL(testInfo.project.use.baseURL ?? "").origin;
      const question = "Which constraint would you measure first?";
      let failing = true;
      let providerCalls = 0;
      await page.route(PROVIDER_URL, async (route) => {
        providerCalls += 1;
        if (failing) {
          await route.fulfill({
            status: 503,
            contentType: "application/json",
            body: JSON.stringify({ error: { message: "synthetic outage" } }),
          });
          return;
        }
        await route.fulfill({
          status: 200,
          contentType: "text/event-stream",
          body: `data: ${JSON.stringify({ id: "recorded", object: "chat.completion.chunk", created: 0, model: "recorded/text", choices: [{ index: 0, delta: { content: question }, finish_reason: "stop" }] })}\n\ndata: [DONE]\n\n`,
        });
      });

      await page.goto(`/${locale}/member/interviews?session=${sessionId}`);
      await page.locator("#practice-secret").fill(testKey);
      const answer = page.locator("#practice-answer");
      const draft = "I would measure p95 latency under real load first.";
      await answer.fill(draft);
      const accepted = async () =>
        (
          await sql`select 1 from prepkit_interview_attempts
            where session_id = ${sessionId} and status = 'accepted'`
        ).length;
      await page.getByRole("button", { name: m.practice.send }).click();

      // Failure: explained, draft kept, nothing counted, nothing saved.
      const alert = page.locator('section[role="alert"]');
      await expect(alert).toContainText(m.practice.errors.provider);
      await expect(answer).toHaveValue(draft);
      await expect.poll(accepted).toBe(0);
      const failedCalls = providerCalls;
      expect(failedCalls).toBeGreaterThan(0);
      const turns = await sql`
        select 1 from prepkit_interview_turns where session_id = ${sessionId}`;
      expect(turns).toHaveLength(0);

      // Recovery: the same draft goes through once the provider answers.
      failing = false;
      const retry = page.getByRole("button", { name: m.practice.regenerate });
      await expect(retry).toBeEnabled();
      await retry.click();
      await expect(page.getByRole("log")).toContainText(question);
      await expect.poll(accepted).toBe(1);
      await expect(alert).toHaveCount(0);
      expect(providerCalls).toBe(failedCalls + 1);

      // The key went to the provider only.
      expect(
        requests.filter(
          (request) =>
            request.url.startsWith(origin) &&
            (request.url.includes(testKey) || request.body.includes(testKey)),
        ),
      ).toEqual([]);
      expect(diagnostics).toEqual([]);
    } finally {
      await sql`delete from prepkit_interview_sessions where id = ${sessionId}`;
      await sql.end({ timeout: 5 });
      await context.close();
    }
  });

  test(`@certification @prepkit-state-matrix ${locale} guest submission: code step, fresh code, and every private status`, async ({
    browser,
  }, testInfo) => {
    test.setTimeout(240_000);
    const sql = database();
    const context = await open(browser, testInfo, locale, 2);
    const staffContext = await open(browser, testInfo, locale, 3);
    const run = randomUUID();
    const url = `https://8.8.8.8/p58-state-${run}`;
    const email = `p58-state-guest-${run}@example.test`;
    const s = m.growth.submit;
    try {
      const page = await context.newPage();
      const { diagnostics } = watch(page);
      await page.goto(`/${locale}/submit`);
      await page.getByLabel(s.urlLabel).fill(url);
      await page.getByLabel(s.titleLabel).fill("Synthetic matrix resource");
      await page.getByLabel(s.typeLabel).selectOption({ index: 1 });
      await page
        .getByLabel(s.descriptionLabel)
        .fill("A synthetic description written for this test run.");
      await page.getByLabel(s.publisherLabel).fill("Synthetic publisher");
      await page.getByLabel(s.originalLabel).check();
      await page.getByLabel(s.emailLabel).fill(email);
      await page.getByRole("button", { name: s.submit }).click();
      await expect(
        page.getByRole("heading", { name: s.verifyTitle }),
      ).toBeVisible();

      // The code step is not a dead end: go back and send it again.
      await page.getByRole("button", { name: s.backToForm }).click();
      await expect(page.getByLabel(s.urlLabel)).toHaveValue(url);
      await page.getByRole("button", { name: s.submit }).click();
      await expect(
        page.getByRole("heading", { name: s.verifyTitle }),
      ).toBeVisible();
      const rows = await sql<{ id: string; status: string }[]>`
        select id, status from prepkit_submissions where submitter_email = ${email}`;
      expect(rows).toEqual([{ id: rows[0]?.id, status: "draft" }]);
      const submissionId = rows[0]?.id ?? "";
      const events = await sql<{ action: string }[]>`
        select action from prepkit_moderation_events
         where submission_id = ${submissionId} order by created_at, id`;
      expect(events.map((event) => event.action)).toEqual([
        "created",
        "verification_reissued",
      ]);

      // A wrong code is refused; the code from the (undelivered) mail works.
      await page.getByLabel(s.codeLabel).fill("w".repeat(43));
      await page.getByRole("button", { name: s.verify }).click();
      // (Next's route announcer is an empty alert region on every page.)
      await expect(
        page.getByRole("alert").filter({ hasText: s.codeInvalid }),
      ).toBeVisible();
      const code = `p58-code-${run}-${"c".repeat(8)}`;
      await sql`update prepkit_submissions
        set email_verification_token_hash = ${sha256(code)} where id = ${submissionId}`;
      await page.getByLabel(s.codeLabel).fill(code);
      await page.getByRole("button", { name: s.verify }).click();
      await expect(
        page.getByRole("heading", { name: s.sentTitle }),
      ).toBeVisible();

      // Pending: the private status page, nothing to do but wait.
      await page.getByRole("link", { name: s.statusLink }).click();
      await page.waitForURL(`**/${locale}/submit/status**`);
      const status = m.growth.status;
      await expect(page.getByText(status.pending)).toBeVisible();
      await expect(page.getByLabel(s.codeLabel)).toHaveCount(0);

      // Changes requested: the note, an edit form and a fresh attestation.
      const staff = await seed(staffContext, sql, `staff-${run}`, "moderator");
      await sql`update prepkit_submissions set status='needs_changes',
        decision='needs_changes', decided_by=${staff.id}, decided_at=now(),
        moderator_notes='Synthetic note: name the publisher.' where id=${submissionId}`;
      await page.reload();
      await expect(page.getByText(status.needsChanges)).toBeVisible();
      await expect(
        page.getByText("Synthetic note: name the publisher."),
      ).toBeVisible();
      await page.getByRole("button", { name: status.edit }).click();
      await page.getByLabel(s.publisherLabel).fill("Synthetic publisher Ltd");
      await page.getByRole("button", { name: status.resubmit }).click();
      await expect(
        page.getByRole("alert").filter({ hasText: s.required }),
      ).toBeVisible();
      await page.getByLabel(s.originalLabel).check();
      await page.getByRole("button", { name: status.resubmit }).click();
      await expect(page.getByText(status.resubmitted)).toBeVisible();
      await expect(page.getByText(status.pending)).toBeVisible();
      const [resent] = await sql<{ status: string; publisher: string }[]>`
        select status, proposal->>'publisherName' as publisher
          from prepkit_submissions where id = ${submissionId}`;
      expect(resent).toEqual({
        status: "pending",
        publisher: "Synthetic publisher Ltd",
      });

      // Rejected: the reason and a way forward.
      await sql`update prepkit_submissions set status='rejected',
        decision='rejected', decided_by=${staff.id}, decided_at=now(),
        moderator_notes='Synthetic note: outside the directory scope.' where id=${submissionId}`;
      await page.reload();
      await expect(page.getByText(status.rejected)).toBeVisible();
      await expect(
        page.getByText("Synthetic note: outside the directory scope."),
      ).toBeVisible();
      await expect(
        page.getByRole("link", { name: s.submitAnother }),
      ).toHaveAttribute("href", `/${locale}/submit`);

      // Draft: the status page takes the emailed code itself.
      const draftUrl = `https://8.8.8.8/p58-state-draft-${run}`;
      const draftToken = `p58-status-${run}-${"s".repeat(8)}`;
      const draftCode = `p58-draft-${run}-${"d".repeat(8)}`;
      await page.goto(`/${locale}/submit`);
      await page.getByLabel(s.urlLabel).fill(draftUrl);
      await page.getByLabel(s.titleLabel).fill("Synthetic draft resource");
      await page.getByLabel(s.typeLabel).selectOption({ index: 1 });
      await page
        .getByLabel(s.descriptionLabel)
        .fill("A second synthetic description for the draft state.");
      await page.getByLabel(s.publisherLabel).fill("Synthetic publisher");
      await page.getByLabel(s.originalLabel).check();
      await page.getByLabel(s.emailLabel).fill(email);
      await page.getByRole("button", { name: s.submit }).click();
      await expect(
        page.getByRole("heading", { name: s.verifyTitle }),
      ).toBeVisible();
      await sql`update prepkit_submissions
        set status_token_hash = ${sha256(draftToken)},
            email_verification_token_hash = ${sha256(draftCode)}
        where submitter_email = ${email} and status = 'draft'`;
      await page.goto(
        `/${locale}/submit/status#token=${encodeURIComponent(draftToken)}`,
      );
      await expect(page.getByText(status.draft)).toBeVisible();
      await page.getByLabel(s.codeLabel).fill(draftCode);
      await page.getByRole("button", { name: s.verify }).click();
      await expect(page.getByText(status.pending)).toBeVisible();
      await expect(page.getByLabel(s.codeLabel)).toHaveCount(0);
      // The one refused code above is the only failed response.
      expect(diagnostics).toEqual([
        "console: Failed to load resource: the server responded with a status of 404 (Not Found)",
      ]);
    } finally {
      // Submissions and their moderation events are append-only evidence;
      // the scratch database is discarded after the run.
      await sql.end({ timeout: 5 });
      await staffContext.close();
      await context.close();
    }
  });

  test(`@certification @prepkit-state-matrix ${locale} member lists and signing out`, async ({
    browser,
  }, testInfo) => {
    test.setTimeout(180_000);
    const sql = database();
    const context = await open(browser, testInfo, locale, 4);
    const sessionId = randomUUID();
    try {
      const member = await seed(
        context,
        sql,
        `lists-${testInfo.project.name}-${locale}`,
      );
      const [listing] = await sql<{ id: string; title: string }[]>`
        select id, title from prepkit_listings where slug = 'p32-directory-listing-0'`;
      expect(listing?.id, "fixture listing").toBeTruthy();
      // A saved target that is no longer listed: a retired copy of the
      // fixture roadmap, so no record another suite reads is changed.
      const gone = randomUUID();
      await sql`insert into prepkit_roadmaps
        select (jsonb_populate_record(null::prepkit_roadmaps, to_jsonb(r) ||
          jsonb_build_object('id', ${gone}::uuid,
            'slug', ${`p58-retired-${gone.slice(0, 8)}`}::text,
            'status', 'retired'))).*
          from prepkit_roadmaps r order by r.slug limit 1`;
      await sql`insert into prepkit_favorites (user_id, target_type, target_id)
        values (${member.id}, 'listing', ${listing?.id ?? ""}),
               (${member.id}, 'roadmap', ${gone})`;
      await sql`insert into prepkit_interview_sessions
        (id,user_id,request_id,request_hash,mode,persona,language,company_id,provider,model)
        values (${sessionId},${member.id},${randomUUID()},'p58-state-lists','technical','neutral',${locale},null,'openrouter','recorded/text')`;
      const page = await context.newPage();
      const { diagnostics } = watch(page);
      const d = m.member.dashboard;

      // Delete one practice session: asks first, cancel keeps it.
      await page.goto(`/${locale}/member`);
      const remove = page.getByRole("button", { name: d.interviewDelete });
      await expect(remove).toHaveCount(1);
      await remove.click();
      await expect(page.getByText(d.interviewDeleteConfirm)).toBeVisible();
      const cancel = page.getByRole("button", {
        name: m.member.privacy.cancel,
      });
      await expect(cancel).toBeFocused();
      await cancel.click();
      await expect(remove).toBeFocused();
      expect(
        await sql`select 1 from prepkit_interview_sessions where id = ${sessionId}`,
      ).toHaveLength(1);
      await remove.click();
      await page
        .getByRole("button", { name: m.member.privacy.deleteConfirm })
        .click();
      await expect(page.getByText(d.interviewsEmpty)).toBeVisible();
      expect(
        await sql`select 1 from prepkit_interview_sessions where id = ${sessionId}`,
      ).toHaveLength(0);

      // Saved items: the unlisted one can be removed, then the listed one.
      await page.goto(`/${locale}/member/saved`);
      const saved = m.member.saved;
      // Rows are found by their item id, not by the button label, which
      // changes while a removal is in flight. Prompt 62 P2-3: every Saved
      // tab is in the page, so only the visible (All) panel's rows count.
      const rows = page
        .locator("main ul > li")
        .filter({ has: page.locator('[id^="pk-saved-"]') })
        .filter({ visible: true });
      await expect(rows).toHaveCount(2);
      const unlisted = rows.filter({ hasText: saved.unavailableItem });
      await expect(unlisted).toHaveCount(1);
      await unlisted.getByRole("button", { name: saved.remove }).click();
      await expect(unlisted).toHaveCount(0);
      await expect(rows).toHaveCount(1);
      expect(
        await sql`select target_type from prepkit_favorites where user_id = ${member.id}`,
      ).toEqual([{ target_type: "listing" }]);
      await expect(rows.first()).toContainText(listing?.title ?? "");
      await rows.first().getByRole("button", { name: saved.remove }).click();
      await expect(
        page.getByRole("heading", { name: saved.emptyTitle }),
      ).toBeVisible();
      expect(
        await sql`select 1 from prepkit_favorites where user_id = ${member.id}`,
      ).toHaveLength(0);

      // Sign out, then the member area asks for sign-in again.
      await page.goto(`/${locale}/sign-out`);
      await page
        .getByRole("button", { name: m.account.signOut.confirm })
        .click();
      await expect(
        page.getByRole("heading", { name: m.account.signOut.doneTitle }),
      ).toBeVisible();
      await page.waitForLoadState("networkidle");
      await page.goto(`/${locale}/member`);
      await expect(page).toHaveURL(
        new RegExp(`/${locale}/(?:sign-in|session-expired)`),
      );
      expect(diagnostics).toEqual([]);
    } finally {
      await sql`delete from prepkit_interview_sessions where id = ${sessionId}`;
      await sql.end({ timeout: 5 });
      await context.close();
    }
  });

  test(`@certification @prepkit-state-matrix ${locale} a rights report from the takedown form is stored with its receipt`, async ({
    browser,
  }, testInfo) => {
    test.setTimeout(180_000);
    const sql = database();
    const context = await open(browser, testInfo, locale, 5);
    const reporterContext = await open(browser, testInfo, locale, 6);
    const label = `${testInfo.project.name}-${locale}`;
    const note = `Synthetic rights note ${randomUUID()}: the license credit names the wrong repository.`;
    try {
      // A member files the report from the takedown form for one record.
      const reporter = await seed(reporterContext, sql, `reporter-${label}`);
      const [listing] = await sql<{ id: string }[]>`
        select id from prepkit_listings where slug = 'p32-directory-listing-1'`;
      expect(listing?.id, "fixture listing").toBeTruthy();
      const form = await reporterContext.newPage();
      const reporterWatch = watch(form);
      const r = m.detail.actions.report;
      await form.goto(
        `/${locale}/legal/takedown?targetType=listing&targetId=${listing?.id}`,
      );
      await form.getByRole("button", { name: r.open }).click();
      await form.getByLabel(r.reasons.attribution).check();
      await form.getByLabel(r.details, { exact: true }).fill(note);
      await form.getByRole("button", { name: r.send, exact: true }).click();
      await expect(form.getByText(r.sent)).toBeVisible();
      const reports = await sql<
        { id: string; reason: string; target_id: string }[]
      >`select id, reason, target_id from prepkit_item_reports
         where user_id = ${reporter.id}`;
      expect(reports).toEqual([
        { id: reports[0]?.id, reason: "attribution", target_id: listing?.id },
      ]);
      // The receipt is immutable audit evidence; no content changed.
      const receipts = await sql`
        select 1 from prepkit_editorial_audit_events
         where entity_id = ${reports[0]?.id ?? ""}
           and action = 'legal_report_received'`;
      expect(receipts).toHaveLength(1);
      expect(reporterWatch.diagnostics).toEqual([]);
    } finally {
      await sql.end({ timeout: 5 });
      await reporterContext.close();
      await context.close();
    }
  });
}
