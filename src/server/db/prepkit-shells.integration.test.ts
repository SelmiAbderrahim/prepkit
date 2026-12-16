// @vitest-environment node
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { storedMagicLinkToken } from "@/server/auth/magic-link-token";
import { readMagicLinkTokenState } from "@/server/prepkit/magic-link-state";
import { applyTestSchema } from "@/test/db-schema";

const databaseUrl = process.env.TEST_DATABASE_URL;
const NOW = new Date("2026-09-26T12:00:00.000Z");
const VALID = "V".repeat(32);
const EXPIRED = "E".repeat(32);
let sql: ReturnType<typeof postgres>;
let database: ReturnType<typeof drizzle>;

beforeAll(async () => {
  if (!databaseUrl)
    throw new Error(
      "TEST_DATABASE_URL is required for PrepKit shell integration tests",
    );
  sql = postgres(databaseUrl, { max: 2, prepare: false });
  await applyTestSchema(sql);
  database = drizzle(sql);
}, 30_000);

beforeEach(async () => {
  await sql`delete from verifications where identifier in (${storedMagicLinkToken(VALID)}, ${storedMagicLinkToken(EXPIRED)})`;
  await sql`insert into verifications (id, identifier, value, expires_at)
    values
      ('00000000-0000-0000-0000-000000003001', ${storedMagicLinkToken(VALID)}, 'opaque-fixture', '2099-01-01T00:00:00.000Z'),
      ('00000000-0000-0000-0000-000000003002', ${storedMagicLinkToken(EXPIRED)}, 'opaque-fixture', ${new Date(NOW.getTime() - 1).toISOString()})`;
});

afterAll(async () => {
  await sql?.end({ timeout: 5 });
});

describe("PrepKit magic-link database boundary", () => {
  it("reads valid, expired, missing, and malformed states without exposing identity", async () => {
    await expect(
      readMagicLinkTokenState(VALID, { db: database as never, now: NOW }),
    ).resolves.toBe("valid");
    await expect(
      readMagicLinkTokenState(EXPIRED, { db: database as never, now: NOW }),
    ).resolves.toBe("expired");
    await expect(
      readMagicLinkTokenState("M".repeat(32), {
        db: database as never,
        now: NOW,
      }),
    ).resolves.toBe("missing");
    await expect(
      readMagicLinkTokenState("malformed", { db: database as never, now: NOW }),
    ).resolves.toBe("missing");
    await expect(readMagicLinkTokenState(VALID)).resolves.toBe("valid");
  });
});
