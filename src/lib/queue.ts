import "server-only";

/**
 * A small in-process job queue: a concurrency cap, retries with exponential
 * backoff, and results kept for a few minutes. Nothing is durable, so a
 * process restart drops everything. The ingestion job uses it to run sources
 * one at a time.
 */

export type JobOptions = {
  /** Max retry attempts including the first run. */
  attempts?: number;
  /** Base delay for exponential backoff in ms. */
  backoffMs?: number;
};

export interface Queue<TData> {
  /** Enqueue a job; returns its id. */
  enqueue(data: TData, opts?: JobOptions): Promise<string>;
  /** Keep a job result for later reads. */
  storeResult(
    jobId: string,
    result: unknown,
    ttlSeconds?: number,
  ): Promise<void>;
  /** Read a stored result. */
  getResult<R>(jobId: string): Promise<R | null>;
  /** Drain the pending jobs, respecting the concurrency cap. */
  process(
    handler: (job: { id: string; data: TData }) => Promise<unknown>,
  ): Promise<void>;
  /** Test/diagnostic — current cap. */
  readonly concurrency: number;
}

type PendingJob<TData> = {
  id: string;
  data: TData;
  attempts: number;
  backoffMs: number;
  delayUntil: number;
};

class InMemoryQueue<TData> implements Queue<TData> {
  readonly concurrency: number;
  #pending: Array<PendingJob<TData>> = [];
  #results = new Map<string, { value: unknown; expiresAt: number }>();
  #active = 0;
  #nextId = 1;

  constructor(cap: number) {
    this.concurrency = Math.max(1, cap);
  }

  async enqueue(data: TData, opts?: JobOptions): Promise<string> {
    const id = `job_${this.#nextId++}`;
    this.#pending.push({
      id,
      data,
      attempts: Math.max(1, opts?.attempts ?? 3),
      backoffMs: Math.max(0, opts?.backoffMs ?? 1_000),
      delayUntil: 0,
    });
    return id;
  }

  async storeResult(
    jobId: string,
    result: unknown,
    ttlSeconds = 300,
  ): Promise<void> {
    this.#results.set(jobId, {
      value: result,
      expiresAt: Date.now() + ttlSeconds * 1000,
    });
  }

  async getResult<R>(jobId: string): Promise<R | null> {
    const entry = this.#results.get(jobId);
    if (!entry) return null;
    if (entry.expiresAt <= Date.now()) {
      this.#results.delete(jobId);
      return null;
    }
    return entry.value as R;
  }

  async process(
    handler: (job: { id: string; data: TData }) => Promise<unknown>,
  ): Promise<void> {
    const peakActive = { v: 0 };
    const runOne = async (job: PendingJob<TData>): Promise<void> => {
      this.#active += 1;
      peakActive.v = Math.max(peakActive.v, this.#active);
      try {
        const result = await handler({ id: job.id, data: job.data });
        await this.storeResult(job.id, result);
      } catch (err) {
        job.attempts -= 1;
        if (job.attempts > 0) {
          // Exponential backoff: 1×, 2×, 4× …
          const delay = job.backoffMs * 2 ** Math.max(0, 3 - job.attempts);
          job.delayUntil = Date.now() + delay;
          this.#pending.push(job);
        } else {
          await this.storeResult(job.id, { error: String(err) });
        }
      } finally {
        this.#active -= 1;
      }
    };

    while (this.#pending.length > 0) {
      const ready = this.#pending.filter((j) => j.delayUntil <= Date.now());
      if (ready.length === 0) {
        // All remaining jobs are waiting on backoff — short sleep then retry.
        await new Promise((r) => setTimeout(r, 5));
        continue;
      }
      const batch = ready.splice(0, this.concurrency);
      // Remove batch from pending (filter+splice above only sliced the copy).
      for (const job of batch) {
        const idx = this.#pending.indexOf(job);
        if (idx >= 0) this.#pending.splice(idx, 1);
      }
      await Promise.all(batch.map(runOne));
    }
    // Expose peak active count for the test assertion that the cap held.
    (this as unknown as { __peakActive: number }).__peakActive = peakActive.v;
  }
}

/** Construct an in-memory queue with an explicit concurrency cap. */
export function createInMemoryQueue<TData>(cap: number): Queue<TData> {
  return new InMemoryQueue<TData>(cap);
}
