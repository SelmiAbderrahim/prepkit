// @vitest-environment node
import { randomUUID } from "node:crypto";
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

import type { CompanyData } from "@/lib/prepkit/companies";
import { __getEmailOutbox, __resetEmailOutbox } from "@/server/email";
import {
  ALERT_SETTLE_MS,
  companyChangeHistory,
  markChangesSeen,
  policiesDueForReview,
  policyAlertSource,
  policyDigestSource,
  publishChanges,
  recentCompanyChanges,
  unseenChanges,
} from "@/server/prepkit/company-changes";
import { writeEditorial } from "@/server/prepkit/company-questions";
import { runNotifications } from "@/server/prepkit/notifications";
import { MEMBERS, type MemberDb, openMemberDb } from "@/test/prepkit-member-db";

import { detectPolicyChanges } from "../../../scripts/prepkit-company-policy-changes.mjs";

let h: MemberDb;
const db = () => h.db as never;
const ADMIN = MEMBERS.first;
const SLUG = "p67-change-co";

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
  await h.sql`delete from prepkit_companies where slug = ${SLUG}`;
  await h.sql`insert into prepkit_member_roles (user_id, role) values (${ADMIN}, 'admin')
    on conflict (user_id) do update set role = 'admin'`;
});
afterEach(async () => {
  await h.sql`delete from prepkit_companies where slug = ${SLUG}`;
});
afterAll(async () => {
  await h.sql`delete from prepkit_member_roles where user_id = ${ADMIN}`;
  vi.unstubAllEnvs();
  await h.close();
});

function company(over: Partial<CompanyData> = {}): CompanyData {
  return {
    slug: SLUG,
    name: "Change Co (synthetic)",
    logo: null,
    interviewProcess: [],
    allowsAI: "some_rounds",
    aiPolicyNotes: "Synthetic policy notes for a test company.",
    sourceUrl: "https://example.com/careers/ai",
    sourcePublishedAt: "2026-06-01",
    verifiedAt: "2026-06-02",
    verifiedBy: ADMIN,
    verificationStatus: "verified",
    policyStaleDays: 90,
    salaries: [],
    status: "approved",
    ...over,
  };
}

async function createCompany() {
  const { id } = await writeEditorial(db(), {
    aggregate: "company",
    action: "create",
    actorId: ADMIN,
    idempotencyKey: `create-${randomUUID()}`,
    reason: "Create a synthetic company",
    data: company(),
  });
  return id as string;
}
async function edit(id: string, version: number, over: Partial<CompanyData>) {
  return writeEditorial(db(), {
    aggregate: "company",
    action: "update",
    actorId: ADMIN,
    id,
    version,
    idempotencyKey: `edit-${randomUUID()}`,
    reason: "Change the policy",
    data: company(over),
  });
}
const drafts = (id: string) =>
  h.sql`select field, old_value, new_value, origin, status, idempotency_key, source_date::text as source_date
    from prepkit_company_changes where company_id = ${id} order by field`;

describe.sequential("change entries from the admin path (C.1, C.2)", () => {
  it("records each changed policy field as a draft, the same entry the seed would make", async () => {
    const id = await createCompany();
    expect(await drafts(id)).toEqual([]);
    await edit(id, 1, { allowsAI: "no", sourcePublishedAt: "2026-12-10" });
    const rows = await drafts(id);
    expect(rows).toEqual([
      expect.objectContaining({
        field: "allowsAI",
        old_value: "some_rounds",
        new_value: "no",
        origin: "admin",
        status: "draft",
        source_date: "2026-12-10",
      }),
      expect.objectContaining({
        field: "sourcePublishedAt",
        old_value: "2026-06-01",
        new_value: "2026-12-10",
      }),
    ]);
    // The seed path's detector on the same before and after gives the same
    // keys, so the same edit is never recorded twice.
    const seed = detectPolicyChanges(
      {
        allowsAI: "some_rounds",
        verificationStatus: "verified",
        policySourceUrl: "https://example.com/careers/ai",
        sourcePublishedAt: "2026-06-01",
      },
      {
        allowsAI: "no",
        verificationStatus: "verified",
        policySourceUrl: "https://example.com/careers/ai",
        sourcePublishedAt: "2026-12-10",
      },
      id,
    );
    expect(seed.map((entry) => entry.idempotencyKey).sort()).toEqual(
      rows.map((row) => row.idempotency_key).sort(),
    );
    for (const entry of seed)
      await h.sql`insert into prepkit_company_changes
        (company_id, change_type, field, old_value, new_value, source_url, source_date, status, origin, idempotency_key)
        values (${id}, 'ai_policy', ${entry.field}, ${entry.oldValue}, ${entry.newValue}, ${entry.sourceUrl},
          ${entry.sourceDate}, 'draft', 'seed', ${entry.idempotencyKey})
        on conflict (idempotency_key) do nothing`;
    expect(await drafts(id)).toHaveLength(2);
  });

  it("records nothing when only notes or process change", async () => {
    const id = await createCompany();
    await edit(id, 1, { aiPolicyNotes: "Reworded synthetic notes." });
    expect(await drafts(id)).toEqual([]);
  });
});

describe.sequential("publishing (C.4) and public history (C.5)", () => {
  it("is admin only, audited and idempotent; drafts stay out of public history", async () => {
    const id = await createCompany();
    await edit(id, 1, { allowsAI: "no" });
    const [row] =
      await h.sql`select id from prepkit_company_changes where company_id = ${id}`;
    expect((await companyChangeHistory(db(), [id])).get(id)).toBeUndefined();
    const input = {
      changeIds: [row!.id as string],
      note: "The careers page now says AI tools are not allowed in live rounds.",
      noteLocale: "en" as const,
      minor: false,
      idempotencyKey: randomUUID(),
    };
    await expect(
      publishChanges(db(), MEMBERS.other, input),
    ).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    expect(await publishChanges(db(), ADMIN, input)).toEqual({
      published: 1,
      replayed: false,
    });
    expect(await publishChanges(db(), ADMIN, input)).toEqual({
      published: 1,
      replayed: true,
    });
    await expect(
      publishChanges(db(), ADMIN, { ...input, note: "Different." }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(
      publishChanges(db(), ADMIN, { ...input, idempotencyKey: randomUUID() }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    const audit =
      await h.sql`select action, aggregate from prepkit_editorial_audit_events
      where entity_id = ${id} and aggregate = 'company_change'`;
    expect(audit).toEqual([{ action: "publish", aggregate: "company_change" }]);
    const history = (await companyChangeHistory(db(), [id])).get(id) ?? [];
    expect(history).toEqual([
      expect.objectContaining({
        field: "allowsAI",
        oldValue: "some_rounds",
        newValue: "no",
        note: input.note,
        noteLocale: "en",
        minor: false,
      }),
    ]);
    expect((await recentCompanyChanges(db(), 10))[0]?.id).toBe(row!.id);
  });
});

describe.sequential("watching and alerts (C.6, C.7, C.8)", () => {
  async function published(id: string, minor = false, minutesAgo = 30) {
    const rows =
      await h.sql`select id from prepkit_company_changes where company_id = ${id} and status = 'draft'`;
    await publishChanges(db(), ADMIN, {
      changeIds: rows.map((row) => row.id as string),
      note: "Synthetic note for members.",
      noteLocale: "en",
      minor,
      idempotencyKey: randomUUID(),
    });
    await h.sql`update prepkit_company_changes set published_at = now() - ${`${minutesAgo} minutes`}::interval
      where company_id = ${id} and status = 'published'`;
  }
  async function watch(userId: string, setting: "each" | "weekly") {
    await h.sql`insert into prepkit_favorites (user_id, target_type, target_id)
      select ${userId}, 'company', id from prepkit_companies where slug = ${SLUG}`;
    await h.sql`insert into prepkit_member_preferences (user_id, policy_alerts, policy_alerts_consent_at, locale)
      values (${userId}, ${setting}, now(), 'en')
      on conflict (user_id) do update set policy_alerts = excluded.policy_alerts, policy_alerts_consent_at = now()`;
  }

  it("emails watchers once per change, batching close changes, with facts and the note", async () => {
    const id = await createCompany();
    await watch(MEMBERS.first, "each");
    await edit(id, 1, { allowsAI: "no", sourcePublishedAt: "2026-12-10" });
    await published(id);
    const now = new Date();
    const run = await runNotifications(db(), [policyAlertSource], {
      send: true,
      now,
    });
    expect(run).toMatchObject({ due: 1, sent: 1 });
    const [mail] = __getEmailOutbox();
    expect(mail?.subject).toBe("AI policy change at Change Co (synthetic)");
    expect(mail?.text).toContain("AI use in interviews");
    expect(mail?.text).toContain("Allowed in some rounds");
    expect(mail?.text).toContain("Synthetic note for members.");
    expect(mail?.text).toContain("https://example.com/careers/ai");
    expect(mail?.text).toContain(
      "Confirm the rules for your interview with your recruiter",
    );
    expect(mail?.html).not.toMatch(/<img/i);
    // Both changes went in one message; a second run sends nothing.
    expect(
      mail?.text.match(/AI use in interviews|Source date/g)?.length,
    ).toBeGreaterThanOrEqual(2);
    expect(
      await runNotifications(db(), [policyAlertSource], { send: true, now }),
    ).toMatchObject({ due: 0, sent: 0 });
  });

  it("waits for the settle window and never emails a minor change", async () => {
    const id = await createCompany();
    await watch(MEMBERS.first, "each");
    await edit(id, 1, { allowsAI: "no" });
    await published(id, false, 1);
    expect(
      await runNotifications(db(), [policyAlertSource], {
        send: false,
        now: new Date(),
      }),
    ).toMatchObject({ due: 0 });
    expect(ALERT_SETTLE_MS).toBe(15 * 60_000);
    const minorId = await (async () => {
      await h.sql`update prepkit_company_changes set published_at = now() - interval '1 hour' where company_id = ${id}`;
      const fresh =
        await h.sql`select version from prepkit_companies where id = ${id}`;
      await edit(id, fresh[0]!.version as number, {
        verificationStatus: "secondhand",
      });
      return id;
    })();
    __resetEmailOutbox();
    await published(minorId, true);
    const run = await runNotifications(db(), [policyAlertSource], {
      send: true,
      now: new Date(),
    });
    // Only the earlier non-minor change is due; the minor one is history only.
    expect(run.sent).toBe(1);
    expect(__getEmailOutbox()[0]?.text).not.toContain("Evidence level");
  });

  it("sends the weekly digest on Mondays only, as a separate choice", async () => {
    const id = await createCompany();
    await watch(MEMBERS.first, "weekly");
    await edit(id, 1, { allowsAI: "no" });
    await published(id);
    const monday = new Date();
    monday.setUTCDate(
      monday.getUTCDate() + ((8 - monday.getUTCDay()) % 7 || 7),
    );
    const tuesday = new Date(monday.getTime() + 86_400_000);
    // Published "30 minutes ago" relative to the real clock; keep it in range.
    await h.sql`update prepkit_company_changes set published_at = ${new Date(monday.getTime() - 86_400_000).toISOString()}::timestamptz where company_id = ${id}`;
    expect(
      await runNotifications(db(), [policyDigestSource], {
        send: false,
        now: tuesday,
      }),
    ).toMatchObject({ due: 0 });
    expect(
      await runNotifications(db(), [policyAlertSource], {
        send: false,
        now: monday,
      }),
    ).toMatchObject({ due: 0 });
    expect(
      await runNotifications(db(), [policyDigestSource], {
        send: true,
        now: monday,
      }),
    ).toMatchObject({ due: 1, sent: 1 });
    expect(__getEmailOutbox()[0]?.subject).toBe(
      "Your weekly AI policy update: 1 change",
    );
  });

  it("shows watchers an in-app notice until they mark it read", async () => {
    const id = await createCompany();
    await h.sql`insert into prepkit_favorites (user_id, target_type, target_id) values (${MEMBERS.first}, 'company', ${id})`;
    await edit(id, 1, { allowsAI: "no" });
    expect(await unseenChanges(db(), MEMBERS.first)).toEqual([]);
    await published(id);
    expect(await unseenChanges(db(), MEMBERS.first)).toHaveLength(1);
    await markChangesSeen(db(), MEMBERS.first);
    expect(await unseenChanges(db(), MEMBERS.first)).toEqual([]);
    // Another member's notice is unaffected.
    expect(await unseenChanges(db(), MEMBERS.other)).toEqual([]);
  });
});

describe("policies due for review", () => {
  it("counts a policy past its review window and one that is unknown", async () => {
    const id = await createCompany();
    const fresh = new Date("2026-06-03T00:00:00Z");
    const before = await policiesDueForReview(db(), fresh);
    // The window is 90 days from 2026-06-02.
    const others = async (now: Date) => {
      const all = await policiesDueForReview(db(), now);
      const [row] = await h.sql`select count(*)::int as n from prepkit_companies
        where slug <> ${SLUG} and (verification_status = 'unverified' or allows_ai = 'unknown'
          or ${now.toISOString()}::timestamptz >= verified_at + policy_stale_days * interval '1 day')`;
      return all - Number(row?.n);
    };
    expect(await others(fresh)).toBe(0);
    expect(await others(new Date("2026-08-31T00:00:00Z"))).toBe(1);
    await edit(id, 1, { allowsAI: "unknown" });
    expect(await policiesDueForReview(db(), fresh)).toBe(before + 1);
  });
});
