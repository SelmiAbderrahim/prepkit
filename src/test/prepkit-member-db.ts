import { randomUUID } from "node:crypto";

import { drizzle } from "drizzle-orm/postgres-js";
import IORedis from "ioredis";
import postgres from "postgres";

import {
  type RedisLike,
  __resetRedisSingleton,
  __setRedisForTesting,
} from "@/lib/redis";
import * as schema from "@/server/db/schema";
import { applyTestSchema } from "@/test/db-schema";

/**
 * Shared disposable-database harness for the prompt 67 member suites: a fresh
 * schema, two members, and Redis flushed between cases. It
 * fails loudly without the test services, like every PrepKit DB suite.
 */
export const MEMBERS = {
  first: "67000000-0000-4000-8000-0000000000f1",
  other: "67000000-0000-4000-8000-0000000000f2",
} as const;
export type MemberName = keyof typeof MEMBERS;

export type TestDb = ReturnType<typeof drizzle<typeof schema>>;
export type MemberDb = {
  sql: ReturnType<typeof postgres>;
  db: TestDb;
  redis: IORedis;
  reset: () => Promise<void>;
  close: () => Promise<void>;
};

export async function openMemberDb(): Promise<MemberDb> {
  const url = process.env.TEST_DATABASE_URL;
  const redisUrl = process.env.TEST_REDIS_URL ?? process.env.REDIS_URL;
  if (!url || !redisUrl)
    throw new Error(
      "TEST_DATABASE_URL and TEST_REDIS_URL are required for this suite",
    );
  const sql = postgres(url, { max: 12, prepare: false, onnotice: () => {} });
  await applyTestSchema(sql);
  const db = drizzle(sql, { schema });
  const redis = new IORedis(redisUrl, {
    lazyConnect: true,
    maxRetriesPerRequest: 0,
  });
  await redis.connect();
  __setRedisForTesting(redis as unknown as RedisLike);
  return {
    sql,
    db,
    redis,
    async reset() {
      await redis.flushdb();
      await sql`delete from users where id in ${sql(Object.values(MEMBERS))}`;
      for (const [name, id] of Object.entries(MEMBERS))
        await sql`insert into users (id, email, email_verified) values (${id}, ${`${name}-p67@example.invalid`}, true)`;
    },
    async close() {
      __resetRedisSingleton();
      await redis.flushdb();
      await redis.quit();
      await sql.end({ timeout: 5 });
    },
  };
}

export const interviewSettings = (over: Record<string, unknown> = {}) => ({
  requestId: randomUUID(),
  mode: "technical" as const,
  persona: "neutral" as const,
  language: "en" as const,
  companyId: null,
  provider: "openrouter" as const,
  model: "recorded/text",
  ...over,
});

export const notAssessed = () => ({
  status: "not_assessed" as const,
  score: null,
  evidence: [] as [],
  tips: [] as string[],
});
export const assessed = (score: number, turnId: string, excerpt: string) => ({
  status: "assessed" as const,
  score,
  evidence: [{ turnId, excerpt }],
  tips: ["Name the trade-off."],
});

/** A full report; pass only the criteria that were assessed. */
export function coreReport(
  scores: Partial<
    Record<
      "correctness" | "communication" | "tradeoffs" | "ai_fluency",
      ReturnType<typeof assessed>
    >
  > = {},
) {
  const keys = [
    "correctness",
    "communication",
    "tradeoffs",
    "ai_fluency",
  ] as const;
  return {
    ...Object.fromEntries(
      keys.map((key) => [key, scores[key] ?? notAssessed()]),
    ),
    notAssessed: keys.filter((key) => !scores[key]),
  };
}
