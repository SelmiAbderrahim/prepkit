// @vitest-environment node
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import { type ErrorKey, translateError } from "@/lib/i18n/errors";
import {
  __getEmailOutbox,
  __resetEmailOutbox,
  __setEmailClientForTesting,
} from "@/server/email";
import { exportAccountData } from "@/server/prepkit/account";
import { valueBlocks } from "@/server/prepkit/dashboard-blocks";
import {
  signNotificationToken,
  verifyNotificationToken,
} from "@/server/prepkit/notification-tokens";
import {
  type DueNotification,
  type NotificationSource,
  readNotificationPreferences,
  runNotifications,
  unsubscribeNotifications,
  updateNotificationPreferences,
} from "@/server/prepkit/notifications";
import type { Context } from "@/server/trpc/context";
import { accountRouter } from "@/server/trpc/routers/account";
import { MEMBERS, type MemberDb, openMemberDb } from "@/test/prepkit-member-db";

let h: MemberDb;
const db = () => h.db as never;
const NOW = new Date("2026-12-13T09:00:00.000Z");

beforeAll(async () => {
  vi.stubEnv(
    "PREPKIT_NEWSLETTER_SECRET",
    "synthetic-notification-secret-32-chars",
  );
  h = await openMemberDb();
}, 60_000);
beforeEach(async () => {
  await h.reset();
  __resetEmailOutbox();
  __setEmailClientForTesting(null);
});
afterEach(() => __setEmailClientForTesting(null));
afterAll(async () => {
  vi.unstubAllEnvs();
  await h.close();
});

const caller = (userId: string, locale: "en" | "ar" = "en") =>
  accountRouter.createCaller({
    db: h.db,
    session: {
      user: { id: userId, email: "x@example.invalid" },
      session: { id: "s", expiresAt: new Date("2099-01-01") },
    },
    locale,
    t: (key: ErrorKey) => translateError(key, locale),
    ip: "203.0.113.67",
  } as unknown as Context);

const item = (userId: string, itemKey: string): DueNotification => ({
  userId,
  email: `${userId}@example.invalid`,
  locale: "en",
  category: "drill_reminder",
  itemKey,
  render: (links) => ({
    subject: "Drills",
    html: `<a href="${links.page}">stop</a>`,
    text: links.page,
  }),
});
const source = (items: DueNotification[]): NotificationSource => ({
  category: "drill_reminder",
  collect: async () => items,
});
const ledger = () =>
  h.sql`select user_id, item_key, status, attempts from prepkit_notification_deliveries order by item_key, user_id`;

describe.sequential("notification preferences", () => {
  it("are all off by default and record when each was turned on", async () => {
    expect(await readNotificationPreferences(db(), MEMBERS.first)).toEqual({
      drillReminders: "off",
      policyAlerts: "off",
      lifecycleEmails: false,
      drillDailyCap: 5,
    });
    await updateNotificationPreferences(db(), MEMBERS.first, {
      drillReminders: "daily",
    });
    const [first] =
      await h.sql`select * from prepkit_member_preferences where user_id = ${MEMBERS.first}`;
    expect(first?.drill_reminders_consent_at).not.toBeNull();
    expect(first?.policy_alerts_consent_at).toBeNull();
    // Changing the cadence keeps the original consent; other settings stay.
    await updateNotificationPreferences(db(), MEMBERS.first, {
      drillReminders: "three_weekly",
      drillDailyCap: 3,
    });
    const [second] =
      await h.sql`select * from prepkit_member_preferences where user_id = ${MEMBERS.first}`;
    expect(second).toMatchObject({
      drill_reminders: "three_weekly",
      drill_reminders_consent_at: first?.drill_reminders_consent_at,
      drill_daily_cap: 3,
      submission_emails: true,
      newsletter_opt_in: false,
    });
    const exported = await exportAccountData(
      db(),
      MEMBERS.first,
      "export-67-a",
    );
    expect(exported.notifications.drillReminders).toBe("three_weekly");
  });

  it("can be turned on and off by any member", async () => {
    for (const patch of [
      { drillReminders: "daily" },
      { policyAlerts: "each" },
      { policyAlerts: "weekly" },
      { policyAlerts: "off", drillReminders: "off" },
      { lifecycleEmails: true, drillDailyCap: 10 },
    ])
      await expect(
        caller(MEMBERS.first).updateNotifications(patch),
      ).resolves.toMatchObject(patch);
    for (const bad of [
      {},
      { drillDailyCap: 11 },
      { drillDailyCap: 0 },
      { policyAlerts: "hourly" },
      { userId: MEMBERS.first, lifecycleEmails: true },
    ])
      await expect(
        caller(MEMBERS.first).updateNotifications(bad),
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("behave as missing while the feature is off", async () => {
    vi.stubEnv("PREPKIT_FEATURE_WEAKNESS_LOOP", "false");
    vi.stubEnv("PREPKIT_FEATURE_CHANGE_ALERTS", "false");
    for (const patch of [
      { drillReminders: "daily" },
      { policyAlerts: "each" },
      { lifecycleEmails: true },
    ])
      await expect(
        caller(MEMBERS.first).updateNotifications(patch),
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(Object.keys(await valueBlocks(db(), MEMBERS.first))).toEqual([
      "nextInterview",
    ]);
    vi.stubEnv("PREPKIT_FEATURE_WEAKNESS_LOOP", "true");
    vi.stubEnv("PREPKIT_FEATURE_CHANGE_ALERTS", "true");
  });
});

describe.sequential("one-click unsubscribe", () => {
  it("accepts only an intact signed token and turns one scope off", async () => {
    const token = signNotificationToken({
      s: MEMBERS.first,
      c: "policy_alerts",
    });
    expect(verifyNotificationToken(token)).toEqual({
      s: MEMBERS.first,
      c: "policy_alerts",
    });
    const [body, signature] = token.split(".") as [string, string];
    const forged = Buffer.from(
      JSON.stringify({ s: MEMBERS.other, c: "policy_alerts" }),
    ).toString("base64url");
    for (const bad of [
      "",
      "x",
      `${forged}.${signature}`,
      `${body}.AAAA`,
      `${token}.x`,
      body,
    ])
      expect(verifyNotificationToken(bad)).toBeNull();
    await updateNotificationPreferences(db(), MEMBERS.first, {
      policyAlerts: "each",
      drillReminders: "daily",
      lifecycleEmails: true,
    });
    await unsubscribeNotifications(db(), MEMBERS.first, "policy_alerts");
    await unsubscribeNotifications(db(), MEMBERS.first, "policy_alerts");
    expect(
      await readNotificationPreferences(db(), MEMBERS.first),
    ).toMatchObject({
      policyAlerts: "off",
      drillReminders: "daily",
      lifecycleEmails: true,
    });
  });
});

describe.sequential("delivery job", () => {
  it("reports without sending or writing in a dry run", async () => {
    const run = await runNotifications(
      db(),
      [source([item(MEMBERS.first, "drill:2026-12-13")])],
      { send: false, now: NOW },
    );
    expect(run).toEqual({
      dryRun: true,
      due: 1,
      sent: 0,
      failed: 0,
      skipped: 0,
      byCategory: { drill_reminder: 1 },
    });
    expect(await ledger()).toHaveLength(0);
    expect(__getEmailOutbox()).toHaveLength(0);
  });

  it("sends each item once per member, even when two jobs overlap", async () => {
    const items = [
      item(MEMBERS.first, "drill:2026-12-13"),
      item(MEMBERS.other, "drill:2026-12-13"),
    ];
    const runs = await Promise.all([
      runNotifications(db(), [source(items)], { send: true, now: NOW }),
      runNotifications(db(), [source(items)], { send: true, now: NOW }),
    ]);
    expect(runs[0].sent + runs[1].sent).toBe(2);
    const again = await runNotifications(db(), [source(items)], {
      send: true,
      now: NOW,
    });
    expect(again).toMatchObject({ due: 0, sent: 0, skipped: 2 });
    expect(__getEmailOutbox()).toHaveLength(2);
    expect((await ledger()).map((row) => row.status)).toEqual(["sent", "sent"]);
    const [mail] = __getEmailOutbox();
    expect(mail?.headers?.["List-Unsubscribe"]).toMatch(
      /^<http:\/\/localhost:3000\/api\/prepkit\/notifications\/unsubscribe\?token=/,
    );
    expect(mail?.headers?.["List-Unsubscribe-Post"]).toBe(
      "List-Unsubscribe=One-Click",
    );
    // No tracking pixel: the message loads nothing.
    expect(mail?.html).not.toMatch(/<img/i);
  });

  it("retries a failed send a bounded number of times", async () => {
    const send = vi.fn(async () => ({ ok: false as const, status: 500 }));
    __setEmailClientForTesting({ send } as never);
    const due = [source([item(MEMBERS.first, "drill:2026-12-14")])];
    for (let i = 0; i < 5; i++)
      await runNotifications(db(), due, { send: true, now: NOW });
    expect(send).toHaveBeenCalledTimes(3);
    expect(await ledger()).toMatchObject([{ status: "failed", attempts: 3 }]);
  });
});
