import { sql } from "drizzle-orm";

/**
 * Readiness.
 *
 * "Ready" means this replica can serve PrepKit: Postgres answers and Redis
 * round-trips (rate limits, idempotency, caches).
 *
 * 200 when every check passes, 503 otherwise, with a per-dependency
 * breakdown and no secrets: names, booleans, and a short error class only.
 */

export type ReadinessCheck = { ok: boolean; error?: string };

const CHECK_TIMEOUT_MS = 3_000;

async function withTimeout<T>(run: () => Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      run(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("timeout")), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function fail(err: unknown): ReadinessCheck {
  return {
    ok: false,
    error: err instanceof Error ? err.message.slice(0, 120) : "unknown",
  };
}

async function checkDb(): Promise<ReadinessCheck> {
  try {
    const { db } = await import("@/server/db/client");
    await withTimeout(() => db.execute(sql`select 1`), CHECK_TIMEOUT_MS);
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

async function checkRedis(): Promise<ReadinessCheck> {
  try {
    const { getRedis } = await import("@/lib/redis");
    const redis = getRedis();
    const key = "health:readyz";
    await withTimeout(async () => {
      await redis.set(key, "1", "EX", 10);
      if ((await redis.get(key)) !== "1") {
        throw new Error("redis read-back mismatch");
      }
    }, CHECK_TIMEOUT_MS);
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

export async function readinessResponse(): Promise<Response> {
  const [db, redis] = await Promise.all([checkDb(), checkRedis()]);
  const ready = db.ok && redis.ok;
  return Response.json(
    { ready, checks: { db, redis } },
    {
      status: ready ? 200 : 503,
      headers: { "cache-control": "no-store" },
    },
  );
}
