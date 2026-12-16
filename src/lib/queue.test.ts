import { describe, expect, it } from "vitest";

import { createInMemoryQueue } from "./queue";

describe("InMemoryQueue", () => {
  it("respects the concurrency cap", async () => {
    const q = createInMemoryQueue<{ n: number }>(2);
    const started: number[] = [];
    const finished: number[] = [];
    let active = 0;
    let peak = 0;

    for (let i = 0; i < 6; i++) {
      await q.enqueue({ n: i });
    }
    await q.process(async (job) => {
      started.push(job.data.n);
      active += 1;
      peak = Math.max(peak, active);
      await new Promise((r) => setTimeout(r, 10));
      active -= 1;
      finished.push(job.data.n);
      return job.data.n * 2;
    });

    expect(started.length).toBe(6);
    expect(finished.length).toBe(6);
    expect(peak).toBeLessThanOrEqual(2);
  });

  it("retries failing jobs with backoff until attempts exhausted", async () => {
    const q = createInMemoryQueue<{ id: string }>(1);
    const seen: string[] = [];
    const jobId = await q.enqueue({ id: "a" }, { attempts: 3, backoffMs: 1 });

    await q.process(async (job) => {
      seen.push(job.data.id);
      throw new Error("boom");
    });

    // Each retry counts as another `seen` entry.
    expect(seen.length).toBe(3);
    const result = await q.getResult<{ error: string }>(jobId);
    expect(result).toEqual({ error: expect.stringContaining("boom") });
  });

  it("eventually succeeds after a transient failure (retry recovers)", async () => {
    const q = createInMemoryQueue<{ id: string }>(1);
    let attempts = 0;
    const jobId = await q.enqueue({ id: "x" }, { attempts: 3, backoffMs: 1 });

    await q.process(async () => {
      attempts += 1;
      if (attempts < 2) throw new Error("transient");
      return { ok: true };
    });
    const result = await q.getResult<{ ok: boolean }>(jobId);
    expect(result).toEqual({ ok: true });
  });

  it("results expire after the TTL", async () => {
    const q = createInMemoryQueue<{ id: string }>(1);
    const jobId = await q.enqueue({ id: "x" });
    await q.process(async () => "done");
    await q.storeResult(jobId, "manually-stored", 0);
    expect(await q.getResult(jobId)).toBeNull();
  });
});
