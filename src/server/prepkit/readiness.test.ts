// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { InMemoryRedis, __setRedisForTesting } from "@/lib/redis";

const execute = vi.fn();
vi.mock("@/server/db/client", () => ({ db: { execute: () => execute() } }));

import { GET } from "@/app/api/readyz/[[...probe]]/route";

import { readinessResponse } from "./readiness";

beforeEach(() => {
  execute.mockReset().mockResolvedValue([{ one: 1 }]);
  __setRedisForTesting(new InMemoryRedis());
});

afterEach(() => __setRedisForTesting(null));

describe("PrepKit readiness after PDF retirement", () => {
  it("reports only Postgres and Redis and never probes a PDF network service", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const response = await readinessResponse();
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      ready: true,
      checks: { db: { ok: true }, redis: { ok: true } },
    });
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });

  it("fails honestly when either retained dependency fails", async () => {
    execute.mockRejectedValueOnce(new Error("database unavailable"));
    const database = await readinessResponse();
    expect(database.status).toBe(503);
    await expect(database.json()).resolves.toMatchObject({
      ready: false,
      checks: { db: { ok: false, error: "database unavailable" } },
    });

    const redis = new InMemoryRedis();
    redis.get = async () => null;
    __setRedisForTesting(redis);
    const cache = await readinessResponse();
    expect(cache.status).toBe(503);
    await expect(cache.json()).resolves.toMatchObject({
      checks: { redis: { ok: false, error: "redis read-back mismatch" } },
    });
  });

  it("returns 404 for a probe sub-path", async () => {
    const response = await GET(
      new Request("http://local.test/api/readyz/pdf"),
      {
        params: Promise.resolve({ probe: ["pdf"] }),
      },
    );
    expect(response.status).toBe(404);
  });
});
