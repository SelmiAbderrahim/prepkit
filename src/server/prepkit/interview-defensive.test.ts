import { createHash, randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  models: vi.fn(async () => ["recorded/text"]),
  redisSet: vi.fn(async () => "OK"),
}));

vi.mock("@/server/prepkit/interview-providers", () => ({
  // P2.4: session creation reads the shared eligible catalog.
  eligibleInterviewModels: async () => ({
    models: (await mocks.models()).map((id) => ({ id, label: id })),
    stale: false,
    fetchedAt: "2026-10-03T00:00:00.000Z",
  }),
}));
vi.mock("@/lib/redis", () => ({
  getRedis: () => ({ set: mocks.redisSet }),
}));

import {
  completeInterviewTurn,
  createInterview,
  finishInterview,
  prepareInterview,
} from "./interview";

const session = {
  id: "28000000-0000-4000-8000-000000000010",
  userId: "28000000-0000-4000-8000-000000000011",
  requestId: "28000000-0000-4000-8000-000000000012",
  requestHash: "synthetic",
  // A NOT NULL column with default `mock` since migration 0035.
  kind: "mock",
  questionPlan: null,
  rubric: null,
  mode: "technical",
  persona: "neutral",
  language: "en",
  companyId: "28000000-0000-4000-8000-000000000013",
  provider: "openrouter",
  model: "recorded/text",
  status: "active",
  startedAt: new Date("2026-09-26T12:00:00.000Z"),
  endedAt: null,
} as const;

const report = {
  correctness: { status: "not_assessed", score: null, evidence: [], tips: [] },
  communication: {
    status: "not_assessed",
    score: null,
    evidence: [],
    tips: [],
  },
  tradeoffs: { status: "not_assessed", score: null, evidence: [], tips: [] },
  ai_fluency: { status: "not_assessed", score: null, evidence: [], tips: [] },
  notAssessed: ["correctness", "communication", "tradeoffs", "ai_fluency"],
};

function fakeDatabase(
  selectResults: unknown[][],
  insertResults: unknown[][] = [],
) {
  const chain = (queue: unknown[][]) => {
    const builder = new Proxy<Record<PropertyKey, unknown>>(
      {},
      {
        get: (_target, property) => {
          if (property === "then")
            return (
              resolve: (value: unknown) => unknown,
              reject: (reason: unknown) => unknown,
            ) => Promise.resolve(queue.shift() ?? []).then(resolve, reject);
          if (property === "returning")
            return () => Promise.resolve(insertResults.shift() ?? []);
          return () => builder;
        },
      },
    );
    return builder;
  };
  const tx = {
    execute: vi.fn(async () => []),
    select: vi.fn(() => chain(selectResults)),
    insert: vi.fn(() => chain([])),
    update: vi.fn(() => chain([])),
    delete: vi.fn(() => chain([])),
  };
  return {
    transaction: async (callback: (value: typeof tx) => unknown) =>
      callback(tx),
    tx,
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-09-26T12:00:00.000Z"));
  mocks.models.mockClear();
  mocks.redisSet.mockClear();
});

afterEach(() => vi.useRealTimers());

describe("interview fail-closed database return guards", () => {
  it("normalizes a legacy null fingerprint and a concurrently removed company", async () => {
    const input = {
      requestId: session.requestId,
      mode: session.mode,
      persona: session.persona,
      language: session.language,
      companyId: session.companyId,
      provider: session.provider,
      model: session.model,
    };
    const existing = {
      ...session,
      requestHash: createHash("sha256")
        .update(JSON.stringify(input))
        .digest("hex"),
    };
    const database = fakeDatabase([
      [existing],
      [existing],
      [],
      [{ fingerprint: null, question: "Synthetic prior question?" }],
      [],
    ]);
    const result = await createInterview(
      session.userId,
      input,
      database as never,
    );
    expect(result.recentQuestions).toEqual([
      { fingerprint: "", question: "Synthetic prior question?" },
    ]);
    expect(result.companyPolicy).toEqual({ allowsAI: "unknown", stale: true });
  });

  // P2.1/P2.4 regression: the catalog fetch used to run inside the
  // transaction after the member advisory lock, holding it for up to 10 s.
  it("reads the eligible catalog before the member lock and keeps replay during an outage", async () => {
    const order: string[] = [];
    mocks.models.mockImplementationOnce(async () => {
      order.push("catalog");
      throw new Error("synthetic outage");
    });
    const input = {
      requestId: session.requestId,
      mode: session.mode,
      persona: session.persona,
      language: session.language,
      companyId: null,
      provider: session.provider,
      model: session.model,
    };
    const existing = {
      ...session,
      companyId: null,
      requestHash: createHash("sha256")
        .update(JSON.stringify(input))
        .digest("hex"),
    };
    const database = fakeDatabase([[existing], [existing], [], [], []]);
    database.tx.execute.mockImplementation(async () => {
      order.push("lock");
      return [];
    });
    const replay = await createInterview(
      session.userId,
      input,
      database as never,
    );
    expect(replay.session.id).toBe(session.id);
    expect(order.slice(0, 2)).toEqual(["catalog", "lock"]);

    mocks.models.mockRejectedValueOnce(new Error("synthetic outage"));
    await expect(
      createInterview(
        session.userId,
        { ...input, requestId: randomUUID() },
        fakeDatabase([[]]) as never,
      ),
    ).rejects.toMatchObject({ code: "SERVICE_UNAVAILABLE" });
    await expect(
      createInterview(
        session.userId,
        { ...input, requestId: randomUUID(), model: "retired/text" },
        fakeDatabase([[]]) as never,
      ),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("fails when a create insert unexpectedly returns no session", async () => {
    const database = fakeDatabase([[]], [[]]);
    await expect(
      createInterview(
        session.userId,
        {
          requestId: randomUUID(),
          mode: "technical",
          persona: "neutral",
          language: "en",
          companyId: null,
          provider: "openrouter",
          model: "recorded/text",
        },
        database as never,
      ),
    ).rejects.toThrow("interviewProviderUnavailable");
  });

  it("fails when a reservation insert unexpectedly returns no attempt", async () => {
    const database = fakeDatabase([[session], [], [], [], []], [[]]);
    await expect(
      prepareInterview(
        session.userId,
        {
          sessionId: session.id,
          requestId: randomUUID(),
          content: "Synthetic answer",
        },
        database as never,
      ),
    ).rejects.toThrow("interviewProviderUnavailable");
  });

  it("fails when a report insert unexpectedly returns no row", async () => {
    const database = fakeDatabase([[session], [], [], []], [[]]);
    await expect(
      finishInterview(session.userId, session.id, report, database as never),
    ).rejects.toThrow("interviewProviderUnavailable");
  });

  it("rejects a completion at the absolute transcript bound", async () => {
    const attempt = {
      id: randomUUID(),
      sessionId: session.id,
      requestId: randomUUID(),
      content: "Synthetic answer",
      status: "reserved",
      createdAt: new Date("2026-09-26T11:59:00.000Z"),
      expiresAt: new Date("2026-09-26T12:05:00.000Z"),
      acceptedAt: null,
    };
    const transcript = Array.from({ length: 100 }, (_, index) => ({
      id: randomUUID(),
      role: index % 2 ? "assistant" : "user",
      content: `Synthetic turn ${index}`,
    }));
    const database = fakeDatabase([[session], [], [attempt], [], transcript]);
    await expect(
      completeInterviewTurn(
        session.userId,
        {
          sessionId: session.id,
          requestId: attempt.requestId,
          content: "A new unique question?",
        },
        database as never,
      ),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    expect(database.tx.select).toHaveBeenCalledTimes(6);
  });
});
