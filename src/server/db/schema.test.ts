import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";

import { and, eq, sql } from "drizzle-orm";
import { getTableConfig } from "drizzle-orm/pg-core";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { applyTestSchema, hasMigrations } from "@/test/db-schema";

import * as schema from "./schema";

const TEST_DB = process.env.TEST_DATABASE_URL;

/**
 * Integration tests against a real Postgres. Skipped unless TEST_DATABASE_URL
 * is set. The test runner spins this up via `docker run postgres:16-alpine`
 * in CI; locally:
 *   docker run -d --name prepkit-it -e POSTGRES_PASSWORD=test \
 *     -e POSTGRES_USER=test -e POSTGRES_DB=test -p 55433:5432 postgres:16-alpine
 *   Point TEST_DATABASE_URL at a disposable PostgreSQL service, then run pnpm test.
 */
const describeIfDb = TEST_DB ? describe : describe.skip;

describeIfDb("schema integration", () => {
  let client: ReturnType<typeof postgres>;
  let db: ReturnType<typeof drizzle<typeof schema>>;

  beforeAll(async () => {
    client = postgres(TEST_DB as string, { max: 2, prepare: false });
    db = drizzle(client, { schema });

    // Apply every migration file in order onto a fresh `public` schema.
    await applyTestSchema(client);
  }, 30_000);

  afterAll(async () => {
    await client?.end({ timeout: 5 });
  });

  async function makeUser(email: string) {
    const [u] = await db.insert(schema.users).values({ email }).returning();
    if (!u) throw new Error("user insert returned nothing");
    return u;
  }

  async function makeTemplate(key: string) {
    const [t] = await db
      .insert(schema.templates)
      .values({
        key,
        name: "Test Template",
        jurisdiction: "US",
        type: "fixture",
        version: 1,
        schemaJson: { fields: [] },
      })
      .returning();
    if (!t) throw new Error("template insert returned nothing");
    return t;
  }

  function first<T>(rows: T[], label: string): T {
    const r = rows[0];
    if (r === undefined) throw new Error(`${label}: insert returned no rows`);
    return r;
  }

  it("inserts and selects every user-owned table", async () => {
    const user = await makeUser(`u-${Date.now()}@test.local`);
    const template = await makeTemplate(`tpl-${Date.now()}`);

    const payer = first(
      await db
        .insert(schema.payerProfiles)
        .values({
          userId: user.id,
          type: "employer",
          legalName: "Acme Inc",
          country: "US",
          einEncrypted: "ZW5jcnlwdGVk",
        })
        .returning(),
      "payer",
    );
    expect(payer.userId).toBe(user.id);

    const payee = first(
      await db
        .insert(schema.payeeProfiles)
        .values({
          userId: user.id,
          name: "Jane Doe",
          classification: "w2",
          country: "US",
          ssnLast4Encrypted: "ZW5jcnlwdGVk",
        })
        .returning(),
      "payee",
    );
    expect(payee.classification).toBe("w2");

    const doc = first(
      await db
        .insert(schema.documents)
        .values({
          userId: user.id,
          payerProfileId: payer.id,
          payeeProfileId: payee.id,
          templateId: template.id,
          jurisdiction: "US-CA",
          payPeriodType: "biweekly",
          periodStart: new Date(),
          periodEnd: new Date(),
          payDate: new Date(),
          currency: "USD",
        })
        .returning(),
      "doc",
    );
    expect(doc.status).toBe("preview");
    expect(doc.watermarked).toBe(true);

    await db.insert(schema.documentLines).values([
      {
        documentId: doc.id,
        kind: "earning",
        label: "Base",
        amountCents: 250_000,
        sortOrder: 0,
      },
      {
        documentId: doc.id,
        kind: "tax",
        label: "Federal",
        amountCents: 50_000,
        sortOrder: 1,
      },
    ]);
    const lines = await db
      .select()
      .from(schema.documentLines)
      .where(eq(schema.documentLines.documentId, doc.id));
    expect(lines).toHaveLength(2);

    await db.insert(schema.payHistory).values({
      userId: user.id,
      payeeProfileId: payee.id,
      year: 2026,
      grossCents: 250_000,
      netCents: 200_000,
    });

    const order = first(
      await db
        .insert(schema.orders)
        .values({
          userId: user.id,
          polarCheckoutId: `co_${Date.now()}`,
          amountCents: 999,
          currency: "USD",
          status: "pending",
          productType: "single",
        })
        .returning(),
      "order",
    );

    await db.insert(schema.entitlements).values({
      userId: user.id,
      orderId: order.id,
      type: "credits",
      creditsRemaining: 1,
    });

    await db.insert(schema.subscriptions).values({
      userId: user.id,
      polarSubscriptionId: `sub_${Date.now()}`,
      status: "active",
      plan: "pro",
    });
  });

  it("cascades documents → documentLines on delete", async () => {
    const user = await makeUser(`cascade-${Date.now()}@test.local`);
    const template = await makeTemplate(`tpl-cascade-${Date.now()}`);
    const payer = first(
      await db
        .insert(schema.payerProfiles)
        .values({
          userId: user.id,
          type: "self",
          legalName: "X",
          country: "US",
        })
        .returning(),
      "payer",
    );
    const payee = first(
      await db
        .insert(schema.payeeProfiles)
        .values({
          userId: user.id,
          name: "Y",
          classification: "owner",
          country: "US",
        })
        .returning(),
      "payee",
    );
    const doc = first(
      await db
        .insert(schema.documents)
        .values({
          userId: user.id,
          payerProfileId: payer.id,
          payeeProfileId: payee.id,
          templateId: template.id,
          jurisdiction: "US",
          payPeriodType: "weekly",
          periodStart: new Date(),
          periodEnd: new Date(),
          payDate: new Date(),
          currency: "USD",
        })
        .returning(),
      "doc",
    );
    await db.insert(schema.documentLines).values({
      documentId: doc.id,
      kind: "earning",
      label: "L",
      amountCents: 100,
    });

    await db.delete(schema.documents).where(eq(schema.documents.id, doc.id));
    const leftover = await db
      .select()
      .from(schema.documentLines)
      .where(eq(schema.documentLines.documentId, doc.id));
    expect(leftover).toHaveLength(0);
  });

  it("rejects duplicate webhookEvents.providerEventId", async () => {
    const eventId = `evt_${Date.now()}_${Math.random()}`;
    await db.insert(schema.webhookEvents).values({
      providerEventId: eventId,
      type: "order.paid",
      payload: { ok: true },
    });
    await expect(
      db.insert(schema.webhookEvents).values({
        providerEventId: eventId,
        type: "order.paid",
        payload: { ok: true },
      }),
    ).rejects.toThrow();
  });

  it("per-user query helper never returns another user's rows", async () => {
    const a = await makeUser(`a-${Date.now()}@test.local`);
    const b = await makeUser(`b-${Date.now()}@test.local`);
    await db.insert(schema.payerProfiles).values([
      { userId: a.id, type: "employer", legalName: "A Co", country: "US" },
      { userId: b.id, type: "employer", legalName: "B Co", country: "US" },
    ]);

    const scoped = async (uid: string) =>
      db
        .select()
        .from(schema.payerProfiles)
        .where(eq(schema.payerProfiles.userId, uid));

    const aRows = await scoped(a.id);
    const bRows = await scoped(b.id);
    expect(aRows.every((r) => r.userId === a.id)).toBe(true);
    expect(bRows.every((r) => r.userId === b.id)).toBe(true);
    expect(aRows.some((r) => r.legalName === "B Co")).toBe(false);

    // Belt-and-suspenders: a join-style scoped check.
    const combined = await db
      .select()
      .from(schema.payerProfiles)
      .where(
        and(
          eq(schema.payerProfiles.userId, a.id),
          eq(schema.payerProfiles.legalName, "B Co"),
        ),
      );
    expect(combined).toHaveLength(0);
  });

  // Only meaningful when migrations have been generated. CI applies the
  // schema with `db:push` and commits only `drizzle/meta/`, so there are no
  // `.sql` files to replay there — see `src/test/db-schema.ts`.
  const itIfMigrations = hasMigrations() ? it : it.skip;

  itIfMigrations(
    "migration smoke test: every generated SQL file parses and applies on an empty schema",
    async () => {
      const dir = path.resolve(__dirname, "../../../drizzle");
      const files = readdirSync(dir)
        .filter((f) => f.endsWith(".sql"))
        .sort();
      expect(files.length).toBeGreaterThan(0);

      await client.unsafe("DROP SCHEMA IF EXISTS smoke CASCADE;");
      await client.unsafe("CREATE SCHEMA smoke;");
      try {
        await client.begin(async (tx) => {
          await tx.unsafe("SET LOCAL search_path TO smoke;");

          // Some historical checkouts retain only additive migrations. Give
          // those migrations the predecessor tables they explicitly alter;
          // the country migration has its own row-level backfill test too.
          const hasBaseline = files.some((file) => file.startsWith("0000_"));
          if (!hasBaseline) {
            await tx.unsafe(`
              CREATE TABLE entitlements (
                user_id uuid NOT NULL,
                type text NOT NULL,
                period_end timestamp with time zone
              );
              CREATE TABLE documents (id uuid PRIMARY KEY);
            `);
          }

          for (const f of files) {
            const sqlText = readFileSync(path.join(dir, f), "utf8");
            for (const stmt of sqlText.split("--> statement-breakpoint")) {
              const trimmed = stmt.trim();
              if (trimmed) await tx.unsafe(trimmed);
            }
          }

          const localeColumn = await tx.unsafe<{ count: string }[]>(`
            SELECT count(*)::text AS count
            FROM information_schema.columns
            WHERE table_schema = 'smoke'
              AND table_name = 'documents'
              AND column_name = 'locale'
              AND is_nullable = 'NO'
              AND column_default = '''en''::text';
          `);
          expect(Number(first(localeColumn, "locale column").count)).toBe(1);

          const rows = await tx.unsafe<{ count: string }[]>(
            `SELECT count(*)::text AS count FROM information_schema.tables WHERE table_schema = 'smoke';`,
          );
          const countRow = first(rows, "smoke count");
          expect(Number(countRow.count)).toBeGreaterThanOrEqual(
            hasBaseline ? 11 : 2,
          );
        });
      } finally {
        await client.unsafe("DROP SCHEMA IF EXISTS smoke CASCADE;");
      }
    },
    30_000,
  );

  it("sanity-checks that webhookEvents inserts and reads back", async () => {
    const eid = `evt_${Date.now()}_${Math.random()}`;
    await db.insert(schema.webhookEvents).values({
      providerEventId: eid,
      type: "test",
      payload: { hello: "world" },
    });
    const rows = await db
      .select()
      .from(schema.webhookEvents)
      .where(eq(schema.webhookEvents.providerEventId, eid));
    expect(first(rows, "webhook").payload).toMatchObject({ hello: "world" });
    // ensure timestamp/now works
    const counts = await db.execute(
      sql`SELECT count(*)::int AS c FROM webhook_events`,
    );
    const count = first(counts as unknown as { c: number }[], "count");
    expect(Number(count.c)).toBeGreaterThan(0);
  });

  it("resolves every declared foreign-key reference", () => {
    const tables = [
      schema.accounts,
      schema.sessions,
      schema.payerProfiles,
      schema.payeeProfiles,
      schema.documents,
      schema.documentLines,
      schema.payHistory,
      schema.orders,
      schema.entitlements,
      schema.subscriptions,
      schema.guestStubs,
      schema.categories,
      schema.sourceRepositories,
      schema.memberRoles,
      schema.prepkitEntitlements,
      schema.prepkitSubscriptions,
      schema.listings,
      schema.listingCategories,
      schema.listingTags,
      schema.listingRoles,
      schema.listingLanguages,
      schema.companies,
      schema.questions,
      schema.companyQuestions,
      schema.roadmaps,
      schema.roadmapNodes,
      schema.roadmapNodeResources,
      schema.roadmapProgress,
      schema.favorites,
      schema.ingestionRuns,
      schema.sourceSnapshots,
      schema.sourceLicenseSnapshots,
      schema.derivedRecords,
      schema.ingestionDeadLetters,
      schema.ingestionAuditEvents,
      schema.interviewSessions,
      schema.interviewAttempts,
      schema.interviewTurns,
      schema.interviewReports,
      schema.interviewDailyUsage,
      schema.listingUpvotes,
      schema.itemReports,
      schema.memberPreferences,
      schema.newsletterSubscribers,
    ];
    const foreignKeys = tables.flatMap(
      (table) => getTableConfig(table).foreignKeys,
    );
    expect(foreignKeys.length).toBeGreaterThanOrEqual(36);
    for (const key of foreignKeys) {
      expect(key.getName()).toMatch(/_fk$/);
    }
  });
});
