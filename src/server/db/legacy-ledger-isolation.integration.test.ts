// @vitest-environment node
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";

import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;
const FRESH_DATABASE = "ledger_isolation_fresh";
const SEEDED_DATABASE = "ledger_isolation_seeded";
const USER_A = "49000000-0000-4000-8000-000000000001";
const USER_B = "49000000-0000-4000-8000-000000000002";
const LEGACY_TABLES = [
  "claim_tokens",
  "document_lines",
  "documents",
  "entitlements",
  "guest_stubs",
  "orders",
  "pay_history",
  "payee_profiles",
  "payer_profiles",
  "subscriptions",
  "templates",
  "webhook_events",
] as const;

let admin: ReturnType<typeof postgres>;
let fresh: ReturnType<typeof postgres>;
let seeded: ReturnType<typeof postgres>;
let beforeChecksums: Record<string, { rows: number; checksum: string }>;

function databaseUrl(name: string): string {
  if (!TEST_DATABASE_URL) {
    throw new Error(
      "TEST_DATABASE_URL is required for the ledger isolation suite",
    );
  }
  const url = new URL(TEST_DATABASE_URL);
  if (
    !["postgres:", "postgresql:"].includes(url.protocol) ||
    !["127.0.0.1", "localhost"].includes(url.hostname)
  ) {
    throw new Error(
      "TEST_DATABASE_URL must target the local disposable PostgreSQL service",
    );
  }
  url.pathname = `/${name}`;
  return url.toString();
}

async function recreateDatabase(name: string) {
  await admin.unsafe(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
  await admin.unsafe(`CREATE DATABASE "${name}"`);
}

function migrationFiles() {
  return readdirSync(path.resolve("drizzle"))
    .filter((file) => /^\d{4}_.+\.sql$/.test(file))
    .sort();
}

async function applyMigration(
  client: ReturnType<typeof postgres>,
  file: string,
) {
  const source = readFileSync(path.resolve("drizzle", file), "utf8");
  for (const statement of source.split("--> statement-breakpoint")) {
    const sql = statement.trim();
    if (sql) await client.unsafe(sql);
  }
}

async function checksums(client: ReturnType<typeof postgres>) {
  const result: Record<string, { rows: number; checksum: string }> = {};
  for (const table of LEGACY_TABLES) {
    const [row] = await client.unsafe<{ rows: number; checksum: string }[]>(
      `select count(*)::int as rows,
              coalesce(md5(string_agg(t::text, E'\\n' order by t.id)), md5('')) as checksum
         from "${table}" t`,
    );
    if (!row) throw new Error(`missing checksum row for ${table}`);
    result[table] = row;
  }
  return result;
}

async function seedRepresentativeLegacyRows(
  client: ReturnType<typeof postgres>,
) {
  await client.unsafe(`
    insert into users (id,email,email_verified) values
      ('${USER_A}','p49-owner@example.invalid',true),
      ('${USER_B}','p49-other@example.invalid',true);
    insert into templates (id,key,name,jurisdiction,type,version,schema_json)
      values ('49000000-0000-4000-8000-000000000010','p49-template','Synthetic fixture','US','fixture',1,'{"fields":[]}');
    insert into payer_profiles (id,user_id,type,legal_name,address,ein_encrypted,country)
      values ('49000000-0000-4000-8000-000000000011','${USER_A}','employer','Fixture LLC','Example address','ciphertext-not-exported','US');
    insert into payee_profiles (id,user_id,name,address,ssn_last4_encrypted,employee_id,classification,country)
      values ('49000000-0000-4000-8000-000000000012','${USER_A}','Synthetic Member','Example address','ciphertext-not-exported','fixture-employee','w2','US');
    insert into orders (id,user_id,polar_checkout_id,dedup_key,polar_checkout_url,polar_order_id,amount_cents,currency,status,product_type,quantity,locale)
      values ('49000000-0000-4000-8000-000000000013','${USER_A}','checkout_fixture','dedup-private','https://checkout.invalid/private','ord_p49_legacy',999,'USD','paid','single',1,'en');
    insert into documents (id,user_id,payer_profile_id,payee_profile_id,template_id,jurisdiction,pay_period_type,period_start,period_end,pay_date,currency,locale,status,watermarked,label,pdf_storage_key,order_id)
      values ('49000000-0000-4000-8000-000000000014','${USER_A}','49000000-0000-4000-8000-000000000011','49000000-0000-4000-8000-000000000012','49000000-0000-4000-8000-000000000010','US','monthly','2026-09-01','2026-09-30','2026-09-30','USD','en','paid',false,'Synthetic record','private/object/key','49000000-0000-4000-8000-000000000013');
    insert into document_lines (id,document_id,kind,label,amount_cents,sort_order)
      values ('49000000-0000-4000-8000-000000000015','49000000-0000-4000-8000-000000000014','earning','Fixture earning',100000,0);
    insert into pay_history (id,user_id,payee_profile_id,year,gross_cents,net_cents)
      values ('49000000-0000-4000-8000-000000000016','${USER_A}','49000000-0000-4000-8000-000000000012',2026,100000,80000);
    insert into entitlements (id,user_id,order_id,type,credits_remaining,renders_used)
      values ('49000000-0000-4000-8000-000000000017','${USER_A}','49000000-0000-4000-8000-000000000013','credits',1,0);
    insert into subscriptions (id,user_id,polar_subscription_id,status,current_period_end,plan)
      values ('49000000-0000-4000-8000-000000000018','${USER_A}','sub_p49_legacy','active','2026-10-29','pro');
    insert into webhook_events (id,provider_event_id,type,payload)
      values ('49000000-0000-4000-8000-000000000019','evt_p49_existing','order.paid','{"digest":"synthetic"}');
    insert into guest_stubs (id,token,product_type,model,attested_at,locale,status,order_id,user_id,document_id)
      values ('49000000-0000-4000-8000-000000000020','guest-p49-token','single','{}','2026-09-29T12:00:00.000Z','en','paid','49000000-0000-4000-8000-000000000013','${USER_A}','49000000-0000-4000-8000-000000000014');
    insert into claim_tokens (id,token_hash,email,expires_at)
      values ('49000000-0000-4000-8000-000000000021','synthetic-hash','claim@example.invalid','2026-10-01');
  `);
}

beforeAll(async () => {
  const adminUrl = databaseUrl("postgres");
  admin = postgres(adminUrl, { max: 1, prepare: false });
  await recreateDatabase(FRESH_DATABASE);
  await recreateDatabase(SEEDED_DATABASE);

  const freshUrl = databaseUrl(FRESH_DATABASE);
  execFileSync("node", ["scripts/migrate.mjs"], {
    cwd: process.cwd(),
    env: { ...process.env, DATABASE_URL: freshUrl, TZ: "UTC" },
    encoding: "utf8",
  });
  fresh = postgres(freshUrl, { max: 2, prepare: false });

  seeded = postgres(databaseUrl(SEEDED_DATABASE), {
    max: 4,
    prepare: false,
  });
  const files = migrationFiles();
  for (const file of files.filter((entry) => !entry.startsWith("0024_"))) {
    await applyMigration(seeded, file);
  }
  await seedRepresentativeLegacyRows(seeded);
  beforeChecksums = await checksums(seeded);
  const cutover = files.find((entry) => entry.startsWith("0024_"));
  if (!cutover) throw new Error("migration 0024 is required for prompt 49");
  await applyMigration(seeded, cutover);
}, 120_000);

afterAll(async () => {
  await fresh?.end({ timeout: 5 });
  await seeded?.end({ timeout: 5 });
  if (admin) {
    await admin.unsafe(
      `DROP DATABASE IF EXISTS "${FRESH_DATABASE}" WITH (FORCE)`,
    );
    await admin.unsafe(
      `DROP DATABASE IF EXISTS "${SEEDED_DATABASE}" WITH (FORCE)`,
    );
    await admin.end({ timeout: 5 });
  }
}, 30_000);

describe.sequential(
  "retained legacy tables stay isolated from the PrepKit ledgers",
  () => {
    it("applies the complete chain to a fresh database with zero isolation violations", async () => {
      const [row] = await fresh<{ violations: number }[]>`
      select count(*)::int as violations
      from prepkit_legacy_isolation_violations()
    `;
      expect(row?.violations).toBe(0);
      const [journal] = await fresh<{ migrations: number }[]>`
      select count(*)::int as migrations from drizzle.__drizzle_migrations
    `;
      expect(journal?.migrations).toBe(migrationFiles().length);
    });

    it("preserves every representative legacy row and checksum when 0024 applies", async () => {
      expect(await checksums(seeded)).toEqual(beforeChecksums);
      expect(
        Object.values(beforeChecksums).every((row) => row.rows === 1),
      ).toBe(true);
    });

    it("rejects Polar identifiers crossing either ledger", async () => {
      await expect(
        seeded.unsafe(`insert into prepkit_orders
        (user_id,polar_order_id,polar_customer_id,product_id,plan,status,billing_reason,total_amount,refunded_amount,currency,observed_via)
        values ('${USER_A}','ord_p49_legacy','customer_fixture','product_fixture','monthly','paid','purchase',2000,0,'USD','fixture')`),
      ).rejects.toThrow(/legacy \w+ ledger/);

      await expect(
        seeded.unsafe(`insert into prepkit_subscriptions
        (user_id,polar_subscription_id,status,plan,lifetime)
        values ('${USER_B}','sub_p49_legacy','active','monthly',false)`),
      ).rejects.toThrow(/legacy \w+ ledger/);
      await expect(
        seeded.unsafe(`insert into prepkit_entitlements
        (user_id,tier,status,source,polar_subscription_id)
        values ('${USER_B}','pro','active','polar_subscription','sub_p49_legacy')`),
      ).rejects.toThrow(/legacy \w+ ledger/);

      await seeded.unsafe(`insert into prepkit_subscriptions
      (user_id,polar_subscription_id,status,plan,lifetime,polar_environment)
      values ('${USER_B}','sub_p49_prepkit','active','monthly',false,'sandbox')`);
      await expect(
        seeded.unsafe(`insert into subscriptions
        (user_id,polar_subscription_id,status,plan)
        values ('${USER_B}','sub_p49_prepkit','active','pro')`),
      ).rejects.toThrow(/PrepKit ledger/);
    });

    it("detects cross-ledger foreign keys and union views", async () => {
      await seeded.unsafe(`alter table prepkit_subscriptions
      add constraint p49_cross_ledger_fk foreign key (user_id)
      references orders(id) not valid`);
      let violations = await seeded<{ kind: string; detail: string }[]>`
      select * from prepkit_legacy_isolation_violations()
    `;
      expect(violations).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ kind: "foreign_key" }),
        ]),
      );
      await seeded.unsafe(
        "alter table prepkit_subscriptions drop constraint p49_cross_ledger_fk",
      );

      await seeded.unsafe(`create view p49_cross_ledger_view as
      select polar_subscription_id from subscriptions
      union all
      select polar_subscription_id from prepkit_subscriptions`);
      violations = await seeded`
      select * from prepkit_legacy_isolation_violations()
    `;
      expect(violations).toEqual(
        expect.arrayContaining([
          { kind: "view", detail: "p49_cross_ledger_view" },
        ]),
      );
      await seeded.unsafe("drop view p49_cross_ledger_view");
      expect(
        await seeded`select * from prepkit_legacy_isolation_violations()`,
      ).toEqual([]);
    });

    it("makes the migration runner exit nonzero when a later view violates isolation", async () => {
      await fresh.unsafe(`create view p49_migrate_violation as
      select polar_subscription_id from subscriptions
      union all
      select polar_subscription_id from prepkit_subscriptions`);
      const result = spawnSync("node", ["scripts/migrate.mjs"], {
        cwd: process.cwd(),
        env: {
          ...process.env,
          DATABASE_URL: databaseUrl(FRESH_DATABASE),
          TZ: "UTC",
        },
        encoding: "utf8",
      });
      expect(result.status).toBe(1);
      expect(`${result.stdout}\n${result.stderr}`).toContain(
        "legacy isolation violation: view p49_migrate_violation",
      );
      await fresh.unsafe("drop view p49_migrate_violation");
    });
  },
);
