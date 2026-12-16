// @vitest-environment node
import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  env: {
    PREPKIT_INDEXNOW_KEY: "synthetic-indexnow-key" as string | undefined,
    REDIS_URL: "redis://127.0.0.1:56380/15" as string | undefined,
  },
  strings: new Map<string, string>(),
  hashes: new Map<string, Record<string, string>>(),
  sorted: new Map<string, Map<string, number>>(),
}));

vi.mock("@/lib/env", () => ({ env: state.env }));
vi.mock("@/lib/seo/site", () => ({
  siteConfig: { url: "https://seo.example.invalid" },
}));

const FakeRedis = vi.hoisted(
  () =>
    class FakeRedis {
      async set(key: string, value: string, ...args: string[]) {
        if (args.includes("NX") && state.strings.has(key)) return null;
        state.strings.set(key, value);
        return "OK";
      }
      async get(key: string) {
        return state.strings.get(key) ?? null;
      }
      async hgetall(key: string) {
        return { ...(state.hashes.get(key) ?? {}) };
      }
      multi() {
        const operations: Array<() => void> = [];
        const chain = {
          zadd: (key: string, _mode: string, score: number, value: string) => {
            operations.push(() => {
              const values = state.sorted.get(key) ?? new Map<string, number>();
              if (!values.has(value)) values.set(value, score);
              state.sorted.set(key, values);
            });
            return chain;
          },
          del: (key: string) => {
            operations.push(() => state.hashes.delete(key));
            return chain;
          },
          hset: (key: string, values: Record<string, string>) => {
            operations.push(() => state.hashes.set(key, { ...values }));
            return chain;
          },
          exec: async () => {
            for (const operation of operations) operation();
            return operations.map(() => [null, 1]);
          },
        };
        return chain;
      }
      async zrangebyscore(
        key: string,
        min: number,
        max: number,
        _limit: string,
        offset: number,
        count: number,
      ) {
        return [...(state.sorted.get(key) ?? new Map())]
          .filter(([, score]) => score >= min && score <= max)
          .sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0]))
          .slice(offset, offset + count)
          .map(([value]) => value);
      }
      async zrem(key: string, ...values: string[]) {
        const set = state.sorted.get(key);
        for (const value of values) set?.delete(value);
        return values.length;
      }
      async del(key: string) {
        state.strings.delete(key);
        return 1;
      }
      async incr(key: string) {
        const next = Number(state.strings.get(key) ?? "0") + 1;
        state.strings.set(key, String(next));
        return next;
      }
      async zadd(key: string, ...pairs: Array<string | number>) {
        const values = state.sorted.get(key) ?? new Map<string, number>();
        for (let index = 0; index < pairs.length; index += 2)
          values.set(String(pairs[index + 1]), Number(pairs[index]));
        state.sorted.set(key, values);
        return pairs.length / 2;
      }
      async eval(_script: string, _keys: number, key: string, owner: string) {
        if (state.strings.get(key) === owner) state.strings.delete(key);
        return 1;
      }
      async quit() {
        return "OK";
      }
    },
);

vi.mock("ioredis", () => ({ default: FakeRedis }));

import { submitIndexNowChanges } from "./indexnow";

const indexXml = (
  shard = "https://seo.example.invalid/sitemaps/pages-en-0.xml",
) => `<sitemapindex><sitemap><loc>${shard}</loc></sitemap></sitemapindex>`;
const urlset = (count: number) =>
  `<urlset>${Array.from(
    { length: count },
    (_, index) =>
      `<url><loc>https://seo.example.invalid/en/page-${index}</loc><lastmod>2026-09-30</lastmod></url>`,
  ).join("")}</urlset>`;

describe("IndexNow publication reconciliation", () => {
  beforeEach(() => {
    state.env.PREPKIT_INDEXNOW_KEY = "synthetic-indexnow-key";
    state.env.REDIS_URL = "redis://127.0.0.1:56380/15";
    state.strings.clear();
    state.hashes.clear();
    state.sorted.clear();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-09-30T12:00:00.000Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("does nothing when ownership is not configured", async () => {
    state.env.PREPKIT_INDEXNOW_KEY = undefined;
    const fetch = vi.spyOn(globalThis, "fetch");
    await expect(submitIndexNowChanges()).resolves.toEqual({
      state: "unconfigured",
      submitted: 0,
    });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("requires durable Redis and a public HTTPS canonical", async () => {
    state.env.REDIS_URL = undefined;
    await expect(submitIndexNowChanges()).rejects.toThrow(
      "IndexNow requires durable Redis",
    );
  });

  it("batches at 500, submits only same-origin locale URLs, and acknowledges accepted work", async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    vi.stubGlobal(
      "fetch",
      async (input: string | URL | Request, init?: RequestInit) => {
        const url = String(input);
        calls.push({ url, init });
        if (url.endsWith("/sitemap.xml")) return new Response(indexXml());
        if (url.includes("/sitemaps/")) return new Response(urlset(501));
        return new Response(null, { status: 202 });
      },
    );
    await expect(submitIndexNowChanges()).resolves.toEqual({
      state: "accepted",
      submitted: 500,
    });
    const submission = calls.find((call) =>
      call.url.includes("api.indexnow.org"),
    );
    const body = JSON.parse(String(submission?.init?.body)) as {
      host: string;
      key: string;
      keyLocation: string;
      urlList: string[];
    };
    expect(body).toMatchObject({
      host: "seo.example.invalid",
      key: "synthetic-indexnow-key",
      keyLocation: "https://seo.example.invalid/indexnow.txt",
    });
    expect(body.urlList).toHaveLength(500);
    expect(
      body.urlList.every((url) =>
        url.startsWith("https://seo.example.invalid/en/"),
      ),
    ).toBe(true);
  });

  it("queues programmatic hubs and approved directory pages from the sitemap inventory", async () => {
    const submitted: string[][] = [];
    vi.stubGlobal(
      "fetch",
      async (input: string | URL | Request, init?: RequestInit) => {
        const url = String(input);
        if (url.endsWith("/sitemap.xml")) return new Response(indexXml());
        if (url.includes("/sitemaps/"))
          return new Response(`<urlset>
            <url><loc>https://seo.example.invalid/en/best</loc><lastmod>2026-09-29</lastmod></url>
            <url><loc>https://seo.example.invalid/en/best/algorithms</loc><lastmod>2026-09-30</lastmod></url>
          </urlset>`);
        submitted.push(
          (JSON.parse(String(init?.body)) as { urlList: string[] }).urlList,
        );
        return new Response(null, { status: 202 });
      },
    );

    await expect(submitIndexNowChanges()).resolves.toEqual({
      state: "accepted",
      submitted: 2,
    });
    expect(submitted).toEqual([
      [
        "https://seo.example.invalid/en/best",
        "https://seo.example.invalid/en/best/algorithms",
      ],
    ]);
  });

  it("retains failed deliveries for a later retry without throwing into publication", async () => {
    vi.stubGlobal("fetch", async (input: string | URL | Request) => {
      const url = String(input);
      if (url.endsWith("/sitemap.xml")) return new Response(indexXml());
      if (url.includes("/sitemaps/")) return new Response(urlset(2));
      throw new Error("synthetic provider outage");
    });
    await expect(submitIndexNowChanges()).resolves.toEqual({
      state: "retry",
      submitted: 0,
    });
    expect([...state.sorted.values()][0]?.size).toBe(2);
    expect([...state.strings.values()]).toContain("1");
  });

  it("returns busy when another worker owns the lease", async () => {
    const namespace = `prepkit:indexnow:${createHash("sha256")
      .update("https://seo.example.invalid")
      .digest("hex")}:lock`;
    state.strings.set(namespace, "another-worker");
    await expect(submitIndexNowChanges()).resolves.toEqual({
      state: "busy",
      submitted: 0,
    });
  });
});
