import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { knownMagicLinkToken } from "./magic-link";

import type { BrowserContext, Page } from "@playwright/test";

import {
  MODEL_LABEL,
  appRequestsWithKey,
  messages,
  newContext,
  recordTraffic,
  seedAccount,
  sql,
  stubModels,
  stubProvider,
  syntheticKey,
} from "./support/prompt70-untested";
import { allowConsoleError, expect, test } from "./support/test";

/**
 * Prompt 70 Phase 5 ("N"): the areas the 2026-12-14 audit did not exercise,
 * against a disposable E2E-enabled production build and its database.
 *
 * - No real email: every account is `@example.test`, a reserved domain the
 *   mail guard never delivers to. Delivery evidence is read from the
 *   database (ledgers, pending rows, verification tokens).
 * - No real OpenRouter: every browser call to openrouter.ai is stubbed and
 *   keys are synthetic `sk-or-v1-` values. Server-side session creation
 *   fetches OpenRouter's public model list, so the chat runs on a session
 *   seeded in the database (see N-2).
 *
 * Needs E2E_SEED_SECRET and DATABASE_URL (or TEST_DATABASE_URL).
 */

const LISTING_SLUG = "100-page-python-intro";
async function settled(page: Page) {
  await page.waitForLoadState("networkidle");
}

function appOrigin(page: Page) {
  return new URL(page.url()).origin;
}

/** A session seeded the way `interview.create` stores one (key-free). */
async function seedPracticeSession(
  db: ReturnType<typeof sql>,
  userId: string,
  locale: "en" | "ar" = "en",
) {
  const sessionId = randomUUID();
  await db`insert into prepkit_interview_sessions
    (id,user_id,request_id,request_hash,mode,persona,language,company_id,provider,model)
    values (${sessionId},${userId},${randomUUID()},'p70-n','technical','neutral',${locale},null,'openrouter','recorded/text')`;
  return sessionId;
}

async function acceptedCount(db: ReturnType<typeof sql>, userId: string) {
  const [row] = await db<{ accepted: number }[]>`
    select count(*)::int as accepted
      from prepkit_interview_attempts a
      join prepkit_interview_sessions s on s.id = a.session_id
     where s.user_id = ${userId} and a.status = 'accepted'`;
  return row?.accepted ?? 0;
}

async function practiceMounted(page: Page) {
  await page.locator("[data-practice]").first().waitFor({ timeout: 90_000 });
}

// ═══ N-1 Account ════════════════════════════════════════════════

test.describe("@prepkit-70-n N-1 account", () => {
  test("@prepkit-70-n N-1 Download my data is complete, owner-scoped and key-free after a practice turn", async ({
    browser,
  }) => {
    test.setTimeout(240_000);
    const m = messages("en").prepkit;
    const db = sql();
    const owner = await newContext(browser, "n1-export", {
      acceptDownloads: true,
    });
    const other = await newContext(browser, "n1-export-other");
    const traffic = recordTraffic(owner);
    const provider = await stubProvider(owner);
    await stubModels(owner);
    const key = syntheticKey();
    try {
      const a = await seedAccount(owner, "n1-owner");
      const b = await seedAccount(other, "n1-other");
      const [listing] = await db<{ id: string }[]>`
        select id from prepkit_listings where slug=${LISTING_SLUG}`;
      expect(listing?.id).toBeTruthy();
      const markerA = `p70-owner-${randomUUID().slice(0, 8)}`;
      const markerB = `p70-other-${randomUUID().slice(0, 8)}`;
      for (const [user, marker] of [
        [a, markerA],
        [b, markerB],
      ] as const) {
        await db`insert into prepkit_favorites (user_id,target_type,target_id)
          values (${user.userId},'listing',${listing!.id}) on conflict do nothing`;
        await db`insert into prepkit_item_reports
          (user_id,target_type,target_id,reason,details,locale,request_id)
          values (${user.userId},'listing',${listing!.id},'other',${`Report ${marker}`},'en',${randomUUID()})`;
        await db`insert into prepkit_support_tickets
          (public_id,user_id,user_email,locale,subject,category,status)
          values (${`pk-${randomUUID().replace(/-/g, "").slice(0, 12)}`},${user.userId},${user.email},'en',${`Help ${marker}`},'account','awaiting_staff')`;
      }
      const sessionB = await seedPracticeSession(db, b.userId);

      // One real practice turn for the owner, with a key in page memory.
      const sessionA = await seedPracticeSession(db, a.userId);
      const page = await owner.newPage();
      await page.goto(`/en/member/interviews?session=${sessionA}`);
      await practiceMounted(page);
      await page.locator("#practice-secret").fill(key);
      const answer = `${markerA} I would cache the hot keys first.`;
      provider.turnReplies.push("Which eviction policy would you pick?");
      await page.locator("#practice-answer").fill(answer);
      await page.getByRole("button", { name: m.practice.send }).click();
      await expect(page.getByRole("log")).toContainText(
        "Which eviction policy would you pick?",
        { timeout: 60_000 },
      );
      await expect.poll(() => acceptedCount(db, a.userId)).toBe(1);

      await page.goto("/en/member/privacy");
      await settled(page);
      const download = page.waitForEvent("download");
      await page.getByRole("button", { name: /Download my data/ }).click();
      const file = await download;
      const path = await file.path();
      const text = readFileSync(path!, "utf8");
      const data = JSON.parse(text) as Record<string, any>;

      // Owner-scoped.
      expect(data.account.id).toBe(a.userId);
      expect(data.account.email).toBe(a.email);
      for (const foreign of [b.userId, b.email, markerB, sessionB])
        expect(text, `export leaks ${foreign}`).not.toContain(foreign);
      // Key-free: neither the key, its secret part nor any key shape.
      expect(text).not.toContain(key);
      expect(text).not.toContain(key.slice("sk-or-v1-".length));
      expect(text).not.toMatch(/sk-or-v1-[0-9a-f]{16}/);
      // Complete: the owner's practice transcript, saved items and reports.
      const interview = (data.interviews as any[]).find(
        (item) => item.id === sessionA,
      );
      expect(interview, "practice session in export").toBeTruthy();
      expect(
        (interview.transcript as any[]).map((turn) => turn.content).join("\n"),
      ).toContain(markerA);
      expect(JSON.stringify(data.favorites)).toContain(LISTING_SLUG);
      expect(JSON.stringify(data.itemReports)).toContain(markerA);
      for (const section of [
        "preferences",
        "notifications",
        "plan",
        "roadmapProgress",
        "submissions",
        "upvotes",
        "rubricHistory",
      ])
        expect(data, `export section ${section}`).toHaveProperty(section);
      // The member's own support requests are personal data too.
      expect(text, "support request in export").toContain(`Help ${markerA}`);

      const audit = await db<{ event_type: string }[]>`
        select event_type from prepkit_account_audit_events
         where user_id=${a.userId} and event_type='data_exported'`;
      expect(audit).toHaveLength(1);
      expect(appRequestsWithKey(traffic, appOrigin(page), key)).toEqual([]);
      expect(provider.calls.map((call) => call.kind)).toEqual(["turn"]);
    } finally {
      await db.end({ timeout: 5 });
      await owner.close();
      await other.close();
    }
  });

  test("@prepkit-70-n N-1 delete account removes the member, audits it and ends the session", async ({
    browser,
  }) => {
    test.setTimeout(180_000);
    const db = sql();
    const context = await newContext(browser, "n1-delete");
    try {
      const member = await seedAccount(context, "n1-delete");
      const page = await context.newPage();
      await page.goto("/en/member/privacy");
      await settled(page);
      await page.getByRole("button", { name: "Delete account" }).click();
      const dialog = page.getByRole("alertdialog");
      await expect(dialog).toBeVisible();
      const confirm = dialog.getByRole("button", {
        name: "Delete permanently",
      });
      // A wrong address keeps the destructive action disabled.
      await dialog.getByRole("textbox").fill(`not-${member.email}`);
      await expect(confirm).toBeDisabled();
      expect(
        await db`select 1 from users where id=${member.userId}`,
      ).toHaveLength(1);
      await dialog.getByRole("textbox").fill(member.email);
      await confirm.click();
      await page.waitForURL((url) => !url.pathname.includes("/member/"), {
        timeout: 30_000,
      });
      await expect
        .poll(
          async () =>
            (await db`select 1 from users where id=${member.userId}`).length,
        )
        .toBe(0);
      const audit = await db<{ event_type: string }[]>`
        select event_type from prepkit_account_audit_events
         where user_id=${member.userId} and event_type='account_deleted'`;
      expect(audit, "account_deleted audit row").toHaveLength(1);
      // The old session cookie no longer opens member pages.
      const after = await context.request.get("/en/member", {
        maxRedirects: 0,
      });
      expect(after.status()).toBe(307);
      // Either the sign-in page or the session-expired notice, never a page.
      expect(after.headers().location).toMatch(
        /\/en\/(sign-in|session-expired)\?next=%2Fen%2Fmember$/,
      );
      // Nothing PrepKit-scoped is left in this browser's storage.
      const left = await page.evaluate(() =>
        [...Object.keys(localStorage), ...Object.keys(sessionStorage)].filter(
          (name) => name.startsWith("prepkit"),
        ),
      );
      expect(left).toEqual([]);
    } finally {
      await db.end({ timeout: 5 });
      await context.close();
    }
  });
});

// ═══ N-2 Practice session (OpenRouter stubbed in the browser) ═══════════════

test.describe("@prepkit-70-n N-2 practice", () => {
  test("@prepkit-70-n N-2 wizard reaches step 4 with the key only in memory and never sent to PrepKit", async ({
    browser,
  }) => {
    test.setTimeout(180_000);
    const m = messages("en").prepkit;
    const context = await newContext(browser, "n2-wizard");
    const traffic = recordTraffic(context);
    const provider = await stubProvider(context);
    await stubModels(context);
    const key = syntheticKey();
    try {
      await seedAccount(context, "n2-wizard");
      const page = await context.newPage();
      await page.goto("/en/member/interviews");
      await page
        .locator("[data-practice-setup]")
        .first()
        .waitFor({ timeout: 90_000 });
      await page
        .getByRole("button", { name: m.practice.setupFlow.next.question })
        .click();
      await page
        .getByRole("button", { name: m.practice.setupFlow.next.settings })
        .click();
      await expect(
        page.locator('[data-practice-step="connect"]'),
      ).toBeVisible();
      await expect(
        page.getByRole("combobox", { name: m.practice.model }),
      ).toHaveValue(MODEL_LABEL, { timeout: 30_000 });
      await page.locator("#practice-secret").fill(key);
      await page.getByRole("button", { name: m.practice.key.test }).click();
      await expect(page.locator("[data-practice-key-outcome]")).toHaveText(
        m.practice.key.outcomes.success,
      );
      await page
        .getByRole("button", { name: m.practice.wizard.nextReview })
        .click();
      await expect(page.locator('[data-practice-step="review"]')).toBeVisible();
      await expect(
        page.getByRole("button", { name: m.practice.start }),
      ).toBeEnabled();
      // Free: the review shows the daily allowance.
      await expect(page.locator("main")).toContainText(/40/);
      const stored = await page.evaluate(() =>
        JSON.stringify({
          local: Object.entries(localStorage),
          session: Object.entries(sessionStorage),
          cookie: document.cookie,
          href: location.href,
        }),
      );
      expect(stored).not.toContain(key.slice("sk-or-v1-".length));
      expect(provider.calls.map((call) => call.kind)).toEqual(["test"]);
      expect(provider.calls[0]?.authorization).toBe(`Bearer ${key}`);
      expect(appRequestsWithKey(traffic, appOrigin(page), key)).toEqual([]);
    } finally {
      await context.close();
    }
  });

  test("@prepkit-70-n N-2 chat, feedback report, and history entry", async ({
    browser,
  }) => {
    test.setTimeout(300_000);
    const m = messages("en").prepkit;
    const db = sql();
    const context = await newContext(browser, "n2-session");
    const traffic = recordTraffic(context);
    const provider = await stubProvider(context);
    await stubModels(context);
    const key = syntheticKey();
    try {
      const member = await seedAccount(context, "n2-session");
      const sessionId = await seedPracticeSession(db, member.userId);
      const page = await context.newPage();
      allowConsoleError(
        page,
        /Failed to load resource: the server responded with a status of 500/,
      );
      await page.goto(`/en/member/interviews?session=${sessionId}`);
      await practiceMounted(page);
      await page.locator("#practice-secret").fill(key);
      const answer = page.locator("#practice-answer");

      // A provider error releases the reservation and costs nothing.
      provider.failNext.push("500");
      const first = `P70N ${randomUUID().slice(0, 6)} I would shard by user id.`;
      await answer.fill(first);
      await page.getByRole("button", { name: m.practice.send }).click();
      await expect(page.locator('section[role="alert"]')).toContainText(
        m.practice.errors.provider,
      );
      await expect(answer).toHaveValue(first);
      expect(await acceptedCount(db, member.userId)).toBe(0);
      await expect
        .poll(
          async () =>
            (
              await db`select 1 from prepkit_interview_attempts
                where session_id=${sessionId} and status in ('reserved','accepted')`
            ).length,
        )
        .toBe(0);

      // The retry is accepted once.
      provider.turnReplies.push("How would you rebalance hot shards?");
      await page.getByRole("button", { name: m.practice.regenerate }).click();
      await expect(page.getByRole("log")).toContainText(
        "How would you rebalance hot shards?",
        { timeout: 60_000 },
      );
      await expect.poll(() => acceptedCount(db, member.userId)).toBe(1);

      // A reload keeps the accepted turn; the key must be typed again.
      await page.reload();
      await practiceMounted(page);
      await page.locator("#practice-secret").fill(key);
      expect(
        provider.calls.filter((call) => call.kind === "turn"),
      ).toHaveLength(2);

      // Feedback report: evidence quotes the member's own words.
      await page.getByRole("button", { name: m.practice.finish }).click();
      await expect(
        page.getByRole("heading", { name: m.practice.report }),
      ).toBeVisible({ timeout: 60_000 });
      await expect(page.getByRole("table")).toBeVisible();
      await expect
        .poll(
          async () =>
            (
              await db<{ report: any }[]>`
                select report from prepkit_interview_reports where session_id=${sessionId}`
            )[0]?.report?.communication?.status,
        )
        .toBe("assessed");

      // History lists the finished session for its owner.
      await page.goto("/en/member/interviews/history");
      await settled(page);
      await expect(
        page.locator(`a[href*="${sessionId}"]`).first(),
      ).toBeVisible();

      expect(appRequestsWithKey(traffic, appOrigin(page), key)).toEqual([]);
      const reportCalls = provider.calls.filter((c) => c.kind === "report");
      expect(reportCalls.length).toBeGreaterThanOrEqual(1);
      expect(
        provider.calls.every((call) => call.authorization === `Bearer ${key}`),
      ).toBe(true);
    } finally {
      await db.end({ timeout: 5 });
      await context.close();
    }
  });
});

// ═══ N-3 Sending flows (mail captured by the reserved-domain guard) ═════════

test.describe("@prepkit-70-n N-3 sending flows", () => {
  test("@prepkit-70-n N-3 newsletter sign-up records a pending consent and a confirmation send; the confirm page fails closed", async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    const nl = messages("en").prepkit.growth;
    const db = sql();
    const context = await newContext(browser, "n3-newsletter");
    const address = `p70n-news-${randomUUID().slice(0, 10)}@example.test`;
    try {
      const page = await context.newPage();
      await page.goto("/en/newsletter");
      await settled(page);
      await page.getByLabel(nl.newsletter.emailLabel).first().fill(address);
      await page
        .getByRole("checkbox", {
          name: new RegExp(nl.newsletter.consent.slice(0, 30)),
        })
        .first()
        .check();
      await page
        .getByRole("button", { name: nl.newsletter.submit })
        .first()
        .click();
      await expect(
        page.getByText(nl.newsletter.successTitle).first(),
      ).toBeVisible();
      const [row] = await db<
        {
          id: string;
          status: string;
          token_version: number;
          confirmation_sent_at: Date | null;
        }[]
      >`select id,status,token_version,confirmation_sent_at
          from prepkit_newsletter_subscribers where email=${address}`;
      expect(row?.status).toBe("pending");
      // The confirmation was handed to the mail pipeline (and stopped by the
      // reserved-domain guard, never delivered).
      expect(row?.confirmation_sent_at).not.toBeNull();
      const consent = await db<{ action: string }[]>`
        select action from prepkit_newsletter_consent_events where subscriber_id=${row!.id}`;
      expect(consent.map((item) => item.action)).toContain("requested");

      // No token, or a forged one, never confirms.
      await page.goto("/en/newsletter/confirm");
      await settled(page);
      await expect(page.getByText(nl.confirm.missingToken)).toBeVisible();
      await page.goto("/en/newsletter/confirm#token=e30.AAAA");
      await settled(page);
      const button = page.getByRole("button", { name: nl.confirm.button });
      if (await button.isVisible()) {
        allowConsoleError(page, /status of 4\d\d/);
        await button.click();
      }
      await expect(page.getByText(nl.confirm.invalidTitle)).toBeVisible();
      const [still] = await db<{ status: string }[]>`
        select status from prepkit_newsletter_subscribers where id=${row!.id}`;
      expect(still?.status).toBe("pending");
    } finally {
      await db.end({ timeout: 5 });
      await context.close();
    }
  });

  test("@prepkit-70-n N-3 newsletter confirmation through the emailed link", async () => {
    // The link lives only in the email body. A production build keeps no
    // outbox (src/server/email/outbox.ts returns early under NODE_ENV
    // production) and exposes no E2E read route, so the link cannot be
    // captured from this runtime.
    test.skip(
      true,
      "harness: no mail capture in a NODE_ENV=production runtime (outbox disabled, no E2E outbox route)",
    );
  });

  test("@prepkit-70-n N-3 resource submission: a member's goes to the queue; a guest's waits for an emailed code that is stored hashed", async ({
    browser,
  }) => {
    test.setTimeout(180_000);
    const t = messages("en").prepkit;
    const submit = t.growth.submit;
    const db = sql();
    const member = await newContext(browser, "n3-submit-member");
    const guest = await newContext(browser, "n3-submit-guest");
    const ids: string[] = [];
    try {
      const account = await seedAccount(member, "n3-submit");
      // Seeded accounts sign up with a password and are unverified; a real
      // member signs in by magic link (or a verified social account), which
      // verifies the address. Submissions require a verified member.
      await db`update users set email_verified=true where id=${account.userId}`;
      for (const [context, kind] of [
        [member, "member"],
        [guest, "guest"],
      ] as const) {
        const page = await context.newPage();
        await page.goto("/en/submit", { waitUntil: "networkidle" });
        await page.waitForFunction(() =>
          Boolean(document.querySelector("form[aria-busy]")),
        );
        // The server resolves the host (DNS only, no fetch) and refuses a
        // reserved name that does not resolve, such as example.test.
        const url = `https://example.com/p70n/${kind}/${randomUUID()}`;
        await page.getByLabel(submit.urlLabel).fill(url);
        await page
          .getByLabel(submit.titleLabel)
          .fill(`P70 N-3 ${kind} resource`);
        await page.getByLabel(submit.typeLabel).selectOption("unknown");
        await page
          .getByLabel(submit.descriptionLabel)
          .fill("An original synthetic description written for this test.");
        await page
          .getByLabel(submit.publisherLabel)
          .fill("Synthetic Publisher");
        await page
          .getByRole("checkbox", {
            name: t.registries.categories.dataStructures.name,
          })
          .check();
        await page.getByLabel(submit.originalLabel).check();
        if (kind === "guest")
          await page
            .getByLabel(submit.emailLabel)
            .fill(`p70n-guest-${randomUUID().slice(0, 8)}@example.test`);
        await page.getByRole("button", { name: submit.submit }).click();
        await expect(
          page.getByRole("heading", {
            name: kind === "member" ? submit.sentTitle : submit.verifyTitle,
          }),
        ).toBeVisible({ timeout: 30_000 });
        const [row] = await db<
          {
            id: string;
            status: string;
            submitter_user_id: string | null;
            email_verification_token_hash: string | null;
          }[]
        >`select id,status,submitter_user_id,email_verification_token_hash
            from prepkit_submissions where normalized_url=${url}`;
        expect(row, `${kind} submission row`).toBeTruthy();
        ids.push(row!.id);
        if (kind === "member") {
          expect(row!.status).toBe("pending");
          expect(row!.submitter_user_id).toBe(account.userId);
        } else {
          expect(row!.status).toBe("draft");
          expect(row!.submitter_user_id).toBeNull();
          // Only a hash of the emailed code is kept.
          expect(row!.email_verification_token_hash).toMatch(/^[0-9a-f]{64}$/);
          // A wrong code never sends it to review.
          await page.getByLabel(submit.codeLabel).fill("000000");
          allowConsoleError(page, /status of 4\d\d/);
          await page.getByRole("button", { name: submit.verify }).click();
          await expect(page.getByText(submit.codeInvalid)).toBeVisible();
          const [after] = await db<{ status: string }[]>`
            select status from prepkit_submissions where id=${row!.id}`;
          expect(after?.status).toBe("draft");
        }
      }
    } finally {
      if (ids.length) {
        await db`alter table prepkit_moderation_events disable trigger prepkit_moderation_events_append_only`;
        try {
          await db`delete from prepkit_moderation_events where submission_id in ${db(ids)}`;
          await db`delete from prepkit_submissions where id in ${db(ids)}`;
        } finally {
          await db`alter table prepkit_moderation_events enable trigger prepkit_moderation_events_append_only`;
        }
      }
      await db.end({ timeout: 5 });
      await member.close();
      await guest.close();
    }
  });

  test("@prepkit-70-n N-3 problem report is stored once for review", async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    const r = messages("en").prepkit.detail.actions.report;
    const db = sql();
    const context = await newContext(browser, "n3-report");
    try {
      const member = await seedAccount(context, "n3-report");
      const page = await context.newPage();
      await page.goto(`/en/listings/${LISTING_SLUG}`);
      await settled(page);
      await page.getByRole("button", { name: r.open }).first().click();
      await page.getByRole("radio", { name: r.reasons.broken_link }).check();
      const note = `P70 N-3 report ${randomUUID().slice(0, 8)}`;
      await page.getByLabel(r.detailsOptional, { exact: true }).fill(note);
      await page.getByRole("button", { name: r.send }).click();
      await expect(page.getByText(r.sent)).toBeVisible();
      const rows = await db<{ reason: string; status: string }[]>`
        select reason,status from prepkit_item_reports
         where user_id=${member.userId} and details=${note}`;
      expect(rows).toEqual([{ reason: "broken_link", status: "open" }]);
    } finally {
      await db.end({ timeout: 5 });
      await context.close();
    }
  });

  test("@prepkit-70-n N-3 support request with captured mail", async () => {
    // Creating a ticket queues a `created_inbox` copy to SUPPORT_INBOX_EMAIL
    // (default support@prepkit.dev) and sends it at once
    // (src/server/trpc/routers/support.ts afterSaved). The live-mail guard
    // only stops reserved recipient domains or a NODE_ENV=test runtime, so
    // on this runtime (placeholder RESEND_API_KEY, NODE_ENV=production) the
    // server would call the real Resend API. Not run until there is a sink.
    test.skip(
      process.env.PROMPT70_SUPPORT_MAIL_SINK !== "1",
      "unsafe: would make a real Resend call for the staff inbox copy (see N-3 finding)",
    );
  });
});

// ═══ N-4 No staff console ═══════════════════════════════════════════════

async function trpcPost(
  context: BrowserContext,
  procedure: string,
  data: unknown,
) {
  return context.request.post(`/api/trpc/${procedure}`, { data });
}

test.describe("@prepkit-70-n N-4 no staff console", () => {
  test("@prepkit-70-n N-4 console pages and admin procedures do not exist, even for an admin", async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    const context = await newContext(browser, "n4-member");
    try {
      await seedAccount(context, "n4-member", "admin");
      for (const path of [
        "/en/console",
        "/en/console/moderation",
        "/en/console/content?kind=company",
        "/en/console/ingestion",
        "/en/console/staff",
        "/en/console/audit",
        "/en/console/reports",
        "/en/console/support",
      ]) {
        const response = await context.request.get(path, { maxRedirects: 0 });
        expect(response.status(), path).toBe(404);
      }
      for (const [procedure, data] of [
        [
          "submissions.approve",
          {
            id: randomUUID(),
            notes: "try",
            idempotencyKey: randomUUID(),
          },
        ],
        [
          "ingestion.requestSync",
          {
            sourceId: "tech-interview-handbook",
            reason: "try",
            idempotencyKey: randomUUID(),
          },
        ],
        [
          "companyQuestions.updateCompany",
          {
            id: randomUUID(),
            version: 1,
            reason: "try",
            idempotencyKey: randomUUID(),
            data: {},
          },
        ],
        [
          "members.setRole",
          {
            targetUserId: randomUUID(),
            role: "admin",
            reason: "try",
            idempotencyKey: randomUUID(),
          },
        ],
      ] as const) {
        const response = await trpcPost(context, procedure, data);
        expect(response.status(), procedure).toBe(404);
      }
    } finally {
      await context.close();
    }
  });
});

// ═══ N-5 Mobile and tablet layout, en and ar ════════════════════════════════

const N5_PUBLIC = [
  "",
  "/search",
  `/listings/${LISTING_SLUG}`,
  "/roadmaps",
  "/questions",
  "/faq",
  "/submit",
  "/sign-in",
];
const N5_MEMBER = [
  "/member",
  "/member/interviews",
  "/member/saved",
  "/member/settings",
];

type LayoutReport = { overflow: string | null; small: string[] };

async function layoutReport(page: Page): Promise<LayoutReport> {
  return page.evaluate(() => {
    const root = document.scrollingElement ?? document.documentElement;
    const overflow =
      root.scrollWidth > root.clientWidth + 1
        ? `scrollWidth ${root.scrollWidth} > ${root.clientWidth}`
        : null;
    const selector =
      'a[href],button,input:not([type="hidden"]),select,textarea,summary,[role="button"],[role="tab"],[role="switch"],[role="checkbox"],[role="radio"],[role="menuitem"],[role="combobox"]';
    const small: string[] = [];
    const seen = new Set<Element>();
    for (const el of document.querySelectorAll<HTMLElement>(selector)) {
      if (el.closest('[aria-hidden="true"],[inert]')) continue;
      const style = getComputedStyle(el);
      if (style.visibility === "hidden" || style.display === "none") continue;
      let target: Element = el;
      if (
        el instanceof HTMLInputElement &&
        (el.type === "checkbox" || el.type === "radio")
      )
        target =
          el.closest("label") ??
          (el.id ? document.querySelector(`label[for="${el.id}"]`) : null) ??
          el;
      if (seen.has(target)) continue;
      seen.add(target);
      const rect = target.getBoundingClientRect();
      // Visually hidden (sr-only) controls, e.g. the skip link at rest.
      if (rect.width <= 1 || rect.height <= 1) continue;
      // WCAG 2.5.5 exception: a link inside a sentence.
      if (
        el.tagName === "A" &&
        style.display === "inline" &&
        el.parentElement &&
        (el.parentElement.textContent ?? "").trim().length >
          (el.textContent ?? "").trim().length + 1
      )
        continue;
      if (rect.width < 44 || rect.height < 44) {
        const name = (
          el.getAttribute("aria-label") ??
          el.textContent ??
          el.getAttribute("name") ??
          ""
        )
          .replace(/\s+/g, " ")
          .trim()
          .slice(0, 32);
        small.push(
          `${el.tagName.toLowerCase()} "${name}" ${Math.round(rect.width)}x${Math.round(rect.height)}`,
        );
      }
    }
    return { overflow, small };
  });
}

for (const viewport of [
  { width: 375, height: 812 },
  { width: 768, height: 1024 },
] as const)
  for (const locale of ["en", "ar"] as const)
    test(`@prepkit-70-n N-5 ${viewport.width}x${viewport.height} ${locale}: no sideways scroll, 44px targets, off-canvas nav`, async ({
      browser,
    }) => {
      test.setTimeout(600_000);
      const nav = messages(locale).prepkit.shell.nav;
      const context = await newContext(
        browser,
        `n5-${viewport.width}-${locale}`,
        {
          viewport,
          locale: locale === "ar" ? "ar-SA" : "en-US",
          hasTouch: viewport.width < 400,
          isMobile: viewport.width < 400,
        },
      );
      const overflow: string[] = [];
      const targets: string[] = [];
      try {
        const page = await context.newPage();
        for (const route of N5_PUBLIC) {
          await page.goto(`/${locale}${route}`);
          await settled(page);
          await expect(page.locator("html")).toHaveAttribute(
            "dir",
            locale === "ar" ? "rtl" : "ltr",
          );
          const report = await layoutReport(page);
          if (report.overflow)
            overflow.push(`/${locale}${route}: ${report.overflow}`);
          if (report.small.length)
            targets.push(
              `/${locale}${route}: ${report.small.length} small, e.g. ${report.small.slice(0, 6).join("; ")}`,
            );
        }

        // Off-canvas navigation on the public header.
        await page.goto(`/${locale}`);
        await settled(page);
        const trigger = page.getByRole("button", { name: nav.menu }).first();
        if (await trigger.isVisible()) {
          await trigger.click();
          const drawer = page.getByRole("dialog");
          await expect(drawer).toBeVisible();
          await expect(
            drawer
              .getByRole("heading", { name: nav.menu })
              .or(drawer.getByText(nav.menu).first()),
          ).toBeVisible();
          const box = await drawer.boundingBox();
          expect(box, "drawer box").toBeTruthy();
          // Opens from the inline start edge: left in en, right in ar.
          if (locale === "ar")
            expect(Math.round(box!.x + box!.width)).toBeGreaterThanOrEqual(
              viewport.width - 1,
            );
          else expect(Math.round(box!.x)).toBeLessThanOrEqual(1);
          expect(box!.width).toBeLessThanOrEqual(viewport.width);
          await page.keyboard.press("Escape");
          await expect(drawer).toBeHidden();
          await expect(trigger).toBeFocused();
          await trigger.click();
          await expect(drawer).toBeVisible();
          await drawer.getByRole("button", { name: nav.closeMenu }).click();
          await expect(drawer).toBeHidden();
          // A link in the drawer navigates and closes it.
          await trigger.click();
          await drawer
            .getByRole("link", { name: nav.roadmaps, exact: true })
            .first()
            .click();
          await page.waitForURL(`**/${locale}/roadmaps`);
          await expect(page.getByRole("dialog")).toBeHidden();
        } else {
          // Wide enough for inline navigation: the primary nav is visible.
          await expect(
            page.getByRole("navigation", { name: nav.primaryLabel }).first(),
          ).toBeVisible();
        }

        await seedAccount(context, `n5-${viewport.width}-${locale}`);
        for (const route of N5_MEMBER) {
          await page.goto(`/${locale}${route}`);
          await settled(page);
          const report = await layoutReport(page);
          if (report.overflow)
            overflow.push(`/${locale}${route}: ${report.overflow}`);
          if (report.small.length)
            targets.push(
              `/${locale}${route}: ${report.small.length} small, e.g. ${report.small.slice(0, 6).join("; ")}`,
            );
        }
      } finally {
        await context.close();
      }
      expect.soft(overflow, "horizontal overflow").toEqual([]);
      expect(targets, "interactive targets under 44x44 px").toEqual([]);
    });

// ═══ N-6 Signed-out flows ═══════════════════════════════════════════════════

test.describe("@prepkit-70-n N-6 signed out", () => {
  test("@prepkit-70-n N-6 member URLs send a visitor to sign-in with the full return path", async ({
    browser,
  }) => {
    const context = await newContext(browser, "n6-anon");
    try {
      for (const path of [
        "/en/member",
        "/en/member/interviews?mode=behavioral&draft=1",
        "/en/member/saved",
        "/ar/member/settings",
        "/en/member/support/new",
      ]) {
        const response = await context.request.get(path, { maxRedirects: 0 });
        expect(response.status(), path).toBe(307);
        const location = new URL(response.headers().location ?? "", "http://x");
        expect(location.pathname, path).toBe(`/${path.slice(1, 3)}/sign-in`);
        expect(location.searchParams.get("next"), path).toBe(path);
      }
      // Member data APIs fail closed for a visitor.
      for (const procedure of ["account.overview", "account.exportData"]) {
        const response =
          procedure === "account.overview"
            ? await context.request.get(`/api/trpc/${procedure}`)
            : await context.request.post(`/api/trpc/${procedure}`, {
                data: { requestId: randomUUID() },
              });
        expect(response.status(), procedure).toBe(401);
      }
      // An off-site return path is dropped.
      const page = await context.newPage();
      await page.goto(
        `/en/sign-in?next=${encodeURIComponent("https://evil.example/steal")}`,
      );
      await settled(page);
      // The raw query is echoed in the RSC route tree; what matters is that
      // no link, form or hidden field carries the off-site target.
      expect(
        await page
          .locator(
            'a[href*="evil.example"],form[action*="evil.example"],input[value*="evil.example"]',
          )
          .count(),
      ).toBe(0);
    } finally {
      await context.close();
    }
  });

  test("@prepkit-70-n N-6 magic-link sign-in from an interrupted report returns to the page with the note kept", async ({
    browser,
  }) => {
    test.setTimeout(180_000);
    const t = messages("en").prepkit;
    const r = t.detail.actions.report;
    const db = sql();
    const context = await newContext(browser, "n6-magic");
    const address = `p70n-magic-${randomUUID().slice(0, 10)}@example.test`;
    try {
      const page = await context.newPage();
      await page.goto(`/en/listings/${LISTING_SLUG}`);
      await settled(page);
      await page.getByRole("button", { name: r.open }).first().click();
      await page.getByRole("radio", { name: r.reasons.incorrect }).check();
      const note = `P70 N-6 interrupted note ${randomUUID().slice(0, 8)}`;
      await page.getByLabel(r.details, { exact: true }).fill(note);
      await page.getByRole("button", { name: r.signIn }).click();
      await page.waitForURL("**/en/sign-in?**");
      const next = new URL(page.url()).searchParams.get("next") ?? "";
      expect(next).toContain(`/en/listings/${LISTING_SLUG}`);

      // The form must be translated; fall back to the key-path labels only
      // to keep exercising the rest of the flow (see N-6 finding).
      const label = page.getByLabel(t.account.signIn.emailLabel, {
        exact: true,
      });
      expect
        .soft(await label.count(), "sign-in email field is translated")
        .toBe(1);
      await label.or(page.getByLabel("Email label")).fill(address);
      const submitButton = page.getByRole("button", {
        name: t.account.signIn.submit,
      });
      expect
        .soft(await submitButton.count(), "sign-in submit is translated")
        .toBe(1);
      await submitButton
        .or(page.getByRole("button", { name: "Submit", exact: true }))
        .click();
      await expect
        .soft(page.getByRole("heading", { name: t.account.sent.title }))
        .toBeVisible();
      // Captured, not emailed: the single-use link is in the database.
      await expect
        .poll(
          async () =>
            (
              await db`select 1 from verifications where value like ${`%${address}%`}`
            ).length,
        )
        .toBe(1);
      const token = await knownMagicLinkToken(db, address);
      const verify = `/en/sign-in/verify?token=${token}&next=${encodeURIComponent(next)}`;
      await page.goto(verify, { waitUntil: "commit" });
      await page.waitForURL(`**/en/listings/${LISTING_SLUG}**`, {
        timeout: 60_000,
      });
      await settled(page);
      // The report form reopens with the interrupted note.
      await expect(page.getByLabel(r.details, { exact: true })).toHaveValue(
        note,
      );
      await page.getByRole("button", { name: r.send }).click();
      await expect(page.getByText(r.sent)).toBeVisible();
      const [user] = await db<{ id: string }[]>`
        select id from users where email=${address}`;
      const reports = await db`select 1 from prepkit_item_reports
        where user_id=${user!.id} and details=${note}`;
      expect(reports).toHaveLength(1);

      // The link works once.
      const reuse = await newContext(browser, "n6-magic-reuse");
      const again = await reuse.newPage();
      await again.goto(verify);
      await settled(again);
      await expect(
        again.getByRole("heading", {
          name: new RegExp(
            `${t.account.verify.invalidTitle}|${t.account.verify.alreadyUsedTitle}`,
          ),
        }),
      ).toBeVisible();
      await reuse.close();
    } finally {
      await db.end({ timeout: 5 });
      await context.close();
    }
  });
});
