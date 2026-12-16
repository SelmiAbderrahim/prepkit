// @vitest-environment node
import { execFileSync } from "node:child_process";

import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { type ErrorKey, translateError } from "@/lib/i18n/errors";
import type { SubmissionProposal } from "@/lib/prepkit/submissions";
import { InMemoryRedis, __setRedisForTesting } from "@/lib/redis";
import * as schema from "@/server/db/schema";
import {
  __getEmailOutbox,
  __resetEmailOutbox,
  __setEmailClientForTesting,
  createInMemoryClient,
} from "@/server/email";
import {
  NewsletterError,
  confirmNewsletter,
  hashNewsletterEmail,
  newsletterManageState,
  purgeExpiredNewsletterRequests,
  subscribeToNewsletter,
  unsubscribeNewsletter,
  updateNewsletterPreferences,
} from "@/server/prepkit/newsletter";
import { signNewsletterToken } from "@/server/prepkit/newsletter-tokens";
import { moderationQueue } from "@/server/prepkit/submissions";
import type { Context } from "@/server/trpc/context";
import { growthRouter } from "@/server/trpc/routers/growth";
import { submissionsRouter } from "@/server/trpc/routers/submissions";
import { applyTestSchema } from "@/test/db-schema";

const databaseUrl = process.env.TEST_DATABASE_URL;
const CLOCK = new Date("2026-09-29T12:00:00.000Z");
const IDS = {
  member: "42000000-0000-4000-8000-000000000101",
  admin: "42000000-0000-4000-8000-000000000102",
} as const;

let sql: ReturnType<typeof postgres>;
let database: ReturnType<typeof drizzle<typeof schema>>;
let serial = 0;

function seedRegistries() {
  execFileSync(process.execPath, ["scripts/seed-prepkit-registries.mjs"], {
    cwd: process.cwd(),
    env: { ...process.env, DATABASE_URL: databaseUrl },
    encoding: "utf8",
  });
}

function proposal(): SubmissionProposal {
  serial += 1;
  return {
    title: `Prompt 42 synthetic resource ${serial}`,
    description: "Original deterministic fixture for the growth queue handoff.",
    url: `https://8.8.8.8/prompt-42-resource-${serial}`,
    publisherName: "Prompt 42 Fixture Publisher",
    type: "resource",
    difficulty: "medium",
    priceModel: "free",
    priceMinor: null,
    currency: null,
    disclosure: null,
    categories: ["algorithms"],
    tags: ["arrays"],
    roles: ["software-engineer"],
    languages: ["typescript"],
    originalContentConfirmed: true,
  };
}

function context(
  locale: "en" | "ar" = "en",
  currentSession: Context["session"] = null,
  ip: string | null = null,
): Context {
  return {
    db: database,
    session: currentSession,
    locale,
    ip,
    t: (key: ErrorKey) => translateError(key, locale),
  };
}

function confirmationToken(index = -1): string {
  const message = __getEmailOutbox().at(index);
  const match = message?.html.match(
    /confirm#token=([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)/,
  );
  if (!match?.[1])
    throw new Error("confirmation token missing from recorded fixture");
  return match[1];
}

beforeAll(async () => {
  if (!databaseUrl) {
    throw new Error(
      "TEST_DATABASE_URL is required for prompt 42 growth integration tests",
    );
  }
  sql = postgres(databaseUrl, { max: 12, prepare: false });
  await applyTestSchema(sql);
  seedRegistries();
  database = drizzle(sql, { schema });
  await sql`
    insert into users (id, email, email_verified, role)
    values
      (${IDS.member}, 'p42-member@example.invalid', true, 'user'),
      (${IDS.admin}, 'p42-admin@example.invalid', true, 'user')
  `;
  await sql`
    insert into prepkit_member_roles (user_id, role)
    values (${IDS.admin}, 'admin')
  `;
  process.env.PREPKIT_NEWSLETTER_SECRET =
    "prompt-42-synthetic-newsletter-secret";
});

beforeEach(() => {
  __resetEmailOutbox();
  __setEmailClientForTesting(createInMemoryClient());
  __setRedisForTesting(new InMemoryRedis());
});

afterAll(async () => {
  __setEmailClientForTesting(null);
  delete process.env.PREPKIT_NEWSLETTER_SECRET;
  await sql?.end({ timeout: 5 });
});

describe.sequential("PrepKit growth database contract", () => {
  it("moves a subscriber pending to confirmed to unsubscribed with timestamped, replay-safe consent evidence", async () => {
    const email = " Lifecycle@Example.Invalid ";
    await expect(
      subscribeToNewsletter(database, {
        email,
        locale: "ar",
        source: "newsletter_page",
        userId: IDS.member,
        now: CLOCK,
      }),
    ).resolves.toEqual({ status: "check_inbox" });
    const firstToken = confirmationToken();
    expect(__getEmailOutbox()).toHaveLength(1);
    expect(__getEmailOutbox()[0]).toMatchObject({
      to: "lifecycle@example.invalid",
      locale: "ar",
      kind: "newsletterConfirm",
    });

    await subscribeToNewsletter(database, {
      email,
      locale: "ar",
      source: "newsletter_page",
      now: new Date(CLOCK.getTime() + 60_000),
    });
    expect(__getEmailOutbox()).toHaveLength(1);

    await subscribeToNewsletter(database, {
      email,
      locale: "ar",
      source: "newsletter_page",
      now: new Date(CLOCK.getTime() + 6 * 60_000),
    });
    expect(__getEmailOutbox()).toHaveLength(2);
    const currentToken = confirmationToken();
    await expect(
      confirmNewsletter(database, firstToken, CLOCK),
    ).rejects.toBeInstanceOf(NewsletterError);
    const confirmed = await confirmNewsletter(
      database,
      currentToken,
      new Date(CLOCK.getTime() + 7 * 60_000),
    );
    await expect(
      confirmNewsletter(
        database,
        currentToken,
        new Date(CLOCK.getTime() + 8 * 60_000),
      ),
    ).resolves.toEqual(confirmed);
    await expect(
      confirmNewsletter(database, "invalid-token", CLOCK),
    ).rejects.toBeInstanceOf(NewsletterError);
    await subscribeToNewsletter(database, {
      email,
      locale: "ar",
      source: "newsletter_page",
      now: new Date(CLOCK.getTime() + 8 * 60_000),
    });
    expect(__getEmailOutbox()).toHaveLength(2);

    const missingManageToken = signNewsletterToken({
      p: "manage",
      s: "42000000-0000-4000-8000-000000000299",
    });
    await expect(
      newsletterManageState(database, "invalid-token"),
    ).rejects.toBeInstanceOf(NewsletterError);
    await expect(
      newsletterManageState(database, missingManageToken),
    ).rejects.toBeInstanceOf(NewsletterError);
    await expect(
      unsubscribeNewsletter(database, "invalid-token", CLOCK),
    ).rejects.toBeInstanceOf(NewsletterError);
    await expect(
      unsubscribeNewsletter(database, missingManageToken, CLOCK),
    ).rejects.toBeInstanceOf(NewsletterError);

    expect(
      await newsletterManageState(database, confirmed.manageToken),
    ).toMatchObject({
      status: "confirmed",
      frequency: "weekly",
      locale: "ar",
      maskedEmail: "l***e@example.invalid",
    });
    await updateNewsletterPreferences(database, {
      token: confirmed.manageToken,
      frequency: "monthly",
      now: new Date(CLOCK.getTime() + 9 * 60_000),
    });
    await updateNewsletterPreferences(database, {
      token: confirmed.manageToken,
      frequency: "monthly",
      now: new Date(CLOCK.getTime() + 10 * 60_000),
    });
    await unsubscribeNewsletter(
      database,
      confirmed.manageToken,
      new Date(CLOCK.getTime() + 11 * 60_000),
    );
    await unsubscribeNewsletter(
      database,
      confirmed.manageToken,
      new Date(CLOCK.getTime() + 12 * 60_000),
    );
    await expect(
      updateNewsletterPreferences(database, {
        token: confirmed.manageToken,
        frequency: "weekly",
        now: new Date(CLOCK.getTime() + 13 * 60_000),
      }),
    ).rejects.toBeInstanceOf(NewsletterError);
    await expect(
      newsletterManageState(database, confirmed.manageToken),
    ).resolves.toMatchObject({ status: "unsubscribed", maskedEmail: null });

    const [subscriber] = await sql<
      {
        status: string;
        email: string | null;
        consented_at: string;
        confirmed_at: string;
        unsubscribed_at: string;
      }[]
    >`
      select status, email, consented_at, confirmed_at, unsubscribed_at
      from prepkit_newsletter_subscribers
      where email_hash=${hashNewsletterEmail("lifecycle@example.invalid")}
    `;
    expect(subscriber).toMatchObject({ status: "unsubscribed", email: null });
    expect(Date.parse(subscriber?.consented_at ?? "")).not.toBeNaN();
    expect(Date.parse(subscriber?.confirmed_at ?? "")).not.toBeNaN();
    expect(Date.parse(subscriber?.unsubscribed_at ?? "")).not.toBeNaN();
    const actions = await sql<{ action: string }[]>`
      select action from prepkit_newsletter_consent_events
      where subscriber_id=(
        select id from prepkit_newsletter_subscribers
        where email_hash=${hashNewsletterEmail("lifecycle@example.invalid")}
      ) order by created_at, action
    `;
    expect(actions.map((row) => row.action)).toEqual([
      "requested",
      "requested",
      "confirmed",
      "preferences_updated",
      "unsubscribed",
    ]);
    expect(
      __getEmailOutbox().filter(
        (entry) => entry.kind === "newsletterUnsubscribed",
      ),
    ).toHaveLength(1);
  });

  it("rejects confirmation after withdrawal and unsubscribes a pending request without a receipt", async () => {
    await subscribeToNewsletter(database, {
      email: "pending-withdrawal@example.invalid",
      locale: "en",
      source: "home",
      now: CLOCK,
    });
    const confirmToken = confirmationToken();
    const [row] = await sql<{ id: string }[]>`
      select id from prepkit_newsletter_subscribers
      where email_hash=${hashNewsletterEmail("pending-withdrawal@example.invalid")}
    `;
    if (!row) throw new Error("pending withdrawal fixture missing");
    const manageToken = signNewsletterToken({ p: "manage", s: row.id });
    await unsubscribeNewsletter(database, manageToken, CLOCK);
    expect(
      __getEmailOutbox().filter(
        (entry) => entry.kind === "newsletterUnsubscribed",
      ),
    ).toHaveLength(0);

    await subscribeToNewsletter(database, {
      email: "withdrawn-before-confirm@example.invalid",
      locale: "en",
      source: "home",
      now: CLOCK,
    });
    const withdrawnConfirmToken = confirmationToken();
    const [withdrawn] = await sql<{ id: string }[]>`
      select id from prepkit_newsletter_subscribers
      where email_hash=${hashNewsletterEmail("withdrawn-before-confirm@example.invalid")}
    `;
    if (!withdrawn) throw new Error("withdrawn confirmation fixture missing");
    await sql`
      update prepkit_newsletter_subscribers
      set status='unsubscribed', email=null, unsubscribed_at=${CLOCK.toISOString()}
      where id=${withdrawn.id}
    `;
    await expect(
      confirmNewsletter(database, withdrawnConfirmToken, CLOCK),
    ).rejects.toBeInstanceOf(NewsletterError);
    expect(confirmToken).toContain(".");
  });

  it("purges only expired pending rows and keeps consent evidence append-only", async () => {
    const old = new Date("2026-09-01T00:00:00.000Z");
    await subscribeToNewsletter(database, {
      email: "pending-retention@example.invalid",
      locale: "en",
      source: "home",
      now: old,
    });
    await expect(
      purgeExpiredNewsletterRequests(
        database,
        new Date("2026-09-08T00:00:00.000Z"),
      ),
    ).resolves.toBe(0);
    await expect(
      purgeExpiredNewsletterRequests(
        database,
        new Date("2026-09-08T00:00:00.001Z"),
      ),
    ).resolves.toBe(1);
    const [proof] = await sql<{ count: number }[]>`
      select count(*)::int as count from prepkit_newsletter_consent_events
      where source='home' and created_at=${old.toISOString()}
    `;
    expect(proof?.count).toBe(1);
    await expect(
      sql`update prepkit_newsletter_consent_events set locale='ar' where source='home' and created_at=${old.toISOString()}`,
    ).rejects.toThrow(/append-only/i);
    await expect(
      sql`delete from prepkit_newsletter_consent_events where source='home' and created_at=${old.toISOString()}`,
    ).rejects.toThrow(/append-only/i);
  });

  it("hands a zero-auth submission into prompt 23's queue and enforces subscribe and submit rate limits", async () => {
    const guestProposal = proposal();
    const created = await submissionsRouter.createCaller(context("ar")).create({
      proposal: guestProposal,
      listingKind: "free_with_badge",
      email: "growth-submit@example.invalid",
      locale: "ar",
    });
    expect(created).toMatchObject({ kind: "created", status: "draft" });
    if (created.kind !== "created") throw new Error("expected created fixture");
    const verificationCode = __getEmailOutbox()
      .at(-1)
      ?.text.match(/[A-Za-z0-9_-]{43}/)?.[0];
    expect(verificationCode).toBeTruthy();
    await submissionsRouter.createCaller(context("ar")).verifyGuest({
      token: verificationCode ?? "",
    });
    const queue = await moderationQueue(database, { limit: 100 });
    expect(queue.items.map((item) => item.id)).toContain(created.id);

    const growth = growthRouter.createCaller(context("en"));
    for (let attempt = 0; attempt < 3; attempt += 1) {
      await expect(
        growth.subscribe({
          email: "rate-newsletter@example.invalid",
          locale: "en",
          surface: "home",
          consent: true,
        }),
      ).resolves.toEqual({ status: "check_inbox" });
    }
    await expect(
      growth.subscribe({
        email: "rate-newsletter@example.invalid",
        locale: "en",
        surface: "home",
        consent: true,
      }),
    ).rejects.toMatchObject({ code: "TOO_MANY_REQUESTS" });

    const submit = submissionsRouter.createCaller(context("en"));
    for (let attempt = 0; attempt < 5; attempt += 1) {
      await expect(
        submit.create({
          proposal: proposal(),
          listingKind: "free_with_badge",
          email: "rate-submit@example.invalid",
          locale: "en",
        }),
      ).resolves.toMatchObject({ kind: "created" });
    }
    await expect(
      submit.create({
        proposal: proposal(),
        listingKind: "free_with_badge",
        email: "rate-submit@example.invalid",
        locale: "en",
      }),
    ).rejects.toMatchObject({ code: "TOO_MANY_REQUESTS" });
  });
});
