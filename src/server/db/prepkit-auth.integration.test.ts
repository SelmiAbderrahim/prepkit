// @vitest-environment node
import IORedis from "ioredis";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { __resetRedisSingleton, __setRedisForTesting } from "@/lib/redis";
import type { RedisLike } from "@/lib/redis";
import { withSignInRateLimit } from "@/server/auth/sign-in-rate-limit";
import { applyTestSchema } from "@/test/db-schema";

const databaseUrl = process.env.TEST_DATABASE_URL;
const redisUrl = process.env.TEST_REDIS_URL ?? process.env.REDIS_URL;
const IDS = {
  admin: "00000000-0000-0000-0000-000000001201",
  target: "00000000-0000-0000-0000-000000001203",
  deleteMe: "00000000-0000-0000-0000-000000001205",
} as const;

let sql: ReturnType<typeof postgres>;
let redis: IORedis;

async function expectConstraint(
  statement: () => Promise<unknown>,
  name: string,
) {
  await expect(statement()).rejects.toThrow(new RegExp(name));
}

beforeAll(async () => {
  if (!databaseUrl) {
    throw new Error(
      "TEST_DATABASE_URL is required for PrepKit auth integration tests",
    );
  }
  if (!redisUrl) {
    throw new Error(
      "TEST_REDIS_URL or REDIS_URL is required for PrepKit auth integration tests",
    );
  }
  sql = postgres(databaseUrl, { max: 10, prepare: false });
  await applyTestSchema(sql);
  redis = new IORedis(redisUrl, { lazyConnect: true, maxRetriesPerRequest: 0 });
  await redis.connect();
  await redis.ping();
  await redis.flushdb();
  __setRedisForTesting(redis as unknown as RedisLike);
  await sql`
    insert into users (id, email, email_verified, role)
    values
      (${IDS.admin}, 'admin@example.test', true, 'user'),
      (${IDS.target}, 'target@example.test', true, 'user'),
      (${IDS.deleteMe}, 'delete@example.test', true, 'user')
  `;
  await sql`insert into prepkit_member_roles (user_id, role) values (${IDS.admin}, 'admin')`;
}, 30_000);

afterAll(async () => {
  __resetRedisSingleton();
  await redis?.flushdb();
  await redis?.quit();
  await sql?.end({ timeout: 5 });
});

describe("PrepKit role migration and immutable audit", () => {
  it("enforces every role and audit CHECK constraint", async () => {
    await expectConstraint(
      () =>
        sql`insert into prepkit_member_roles (user_id, role) values (${IDS.target}, 'superadmin')`,
      "prepkit_member_roles_role_check",
    );
    await expectConstraint(
      () => sql`insert into prepkit_role_audit_events
        (target_user_id, actor_user_id, actor_kind, from_role, to_role, reason, idempotency_key)
        values (${IDS.target}, ${IDS.admin}, 'owner', 'user', 'admin', 'bad', 'bad-actor')`,
      "prepkit_role_audit_events_actor_kind_check",
    );
    await expectConstraint(
      () => sql`insert into prepkit_role_audit_events
        (target_user_id, actor_user_id, actor_kind, from_role, to_role, reason, idempotency_key)
        values (${IDS.target}, ${IDS.admin}, 'admin', 'guest', 'admin', 'bad', 'bad-role')`,
      "prepkit_role_audit_events_roles_check",
    );
  });

  it("rejects audit UPDATE/DELETE and preserves audit evidence after user cascade", async () => {
    await sql`insert into prepkit_member_roles (user_id, role) values (${IDS.deleteMe}, 'moderator')`;
    await sql`insert into prepkit_role_audit_events
      (target_user_id, actor_user_id, actor_kind, from_role, to_role, reason, idempotency_key)
      values (${IDS.deleteMe}, ${IDS.admin}, 'admin', 'user', 'moderator', 'Deletion evidence', 'delete-evidence')`;
    await expectConstraint(
      () =>
        sql`update prepkit_role_audit_events set reason = 'tampered' where idempotency_key = 'delete-evidence'`,
      "append-only",
    );
    await expectConstraint(
      () =>
        sql`delete from prepkit_role_audit_events where idempotency_key = 'delete-evidence'`,
      "append-only",
    );
    await sql`delete from users where id = ${IDS.deleteMe}`;
    const rows = await Promise.all([
      sql`select * from prepkit_member_roles where user_id = ${IDS.deleteMe}`,
      sql`select * from prepkit_role_audit_events where target_user_id = ${IDS.deleteMe}`,
    ]);
    expect(rows[0]).toHaveLength(0);
    expect(rows[1]).toHaveLength(1);
  });
});

describe("real Redis sign-in rate limits", () => {
  it("enforces sign-in IP and subject budgets without account enumeration", async () => {
    await redis.flushdb();
    const authHandler = async () => Response.json({ status: true });
    const wrapped = withSignInRateLimit(authHandler);
    const outcomes: Array<{ status: number; body: string }> = [];
    for (const email of [
      "existing@example.test",
      "existing@example.test",
      "existing@example.test",
      "existing@example.test",
    ]) {
      const response = await wrapped(
        new Request("http://localhost/api/auth/sign-in/magic-link", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-real-ip": "203.0.113.50",
          },
          body: JSON.stringify({ email }),
        }),
      );
      outcomes.push({ status: response.status, body: await response.text() });
    }
    expect(outcomes.slice(0, 3)).toEqual(
      Array.from({ length: 3 }, () => ({
        status: 200,
        body: '{"status":true}',
      })),
    );
    expect(outcomes[3]?.status).toBe(429);
    expect(outcomes[3]?.body).not.toContain("existing@example.test");

    await redis.flushdb();
    const known = await wrapped(
      new Request("http://localhost/api/auth/sign-in/magic-link", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-real-ip": "203.0.113.51",
        },
        body: JSON.stringify({ email: "admin@example.test" }),
      }),
    );
    const unknown = await wrapped(
      new Request("http://localhost/api/auth/sign-in/magic-link", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-real-ip": "203.0.113.52",
        },
        body: JSON.stringify({ email: "unknown@example.test" }),
      }),
    );
    expect({ status: known.status, body: await known.text() }).toEqual({
      status: unknown.status,
      body: await unknown.text(),
    });
  });
});
