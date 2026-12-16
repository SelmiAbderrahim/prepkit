import { describe, expect, it } from "vitest";

import * as buggy from "./buggy";
import * as fixed from "./fixed";

// Each check resolves to true when the implementation meets the brief. It
// must be false on the shipped (buggy) code and true on the fixed code.
// Ordering is controlled with microtasks and zero-delay timers only.
type User = fixed.User;
// Structural type: the fixed class has an extra private field, so
// `typeof fixed` would not accept the buggy module.
type Impl = {
  ApiSession: new (
    tokens: fixed.TokenPair,
    refreshTokens: fixed.RefreshFn,
    now?: () => number,
  ) => {
    accessToken(): Promise<string>;
    loadUsers(ids: string[], fetchUsers: fixed.FetchUsersFn): Promise<User[]>;
  };
};

const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
const fresh = {
  access: "a0",
  refresh: "r0",
  expiresAt: Number.MAX_SAFE_INTEGER,
};
const expired = { access: "a0", refresh: "r0", expiresAt: 0 };

const checks = {
  // d1 concurrency: three callers see an expired token at once. The refresh
  // token is single use, so only one refresh may be sent and all succeed.
  d1: async (impl: Impl) => {
    const used = new Set<string>();
    let calls = 0;
    const refresh = async (token: string) => {
      calls += 1;
      await tick();
      if (used.has(token)) throw new Error("refresh token already used");
      used.add(token);
      return {
        access: `a${calls}`,
        refresh: `r${calls}`,
        expiresAt: Number.MAX_SAFE_INTEGER,
      };
    };
    const session = new impl.ApiSession(expired, refresh, () => 1_000);
    const results = await Promise.allSettled([
      session.accessToken(),
      session.accessToken(),
      session.accessToken(),
    ]);
    return (
      calls === 1 && results.every((result) => result.status === "fulfilled")
    );
  },
  // d2 dropped_requirement: at most 4 batch requests in flight.
  d2: async (impl: Impl) => {
    let inFlight = 0;
    let peak = 0;
    const fetchUsers = async (batch: string[]) => {
      inFlight += 1;
      peak = Math.max(peak, inFlight);
      await tick();
      inFlight -= 1;
      return batch.map((id) => ({ id, name: id }));
    };
    const session = new impl.ApiSession(
      fresh,
      async () => fresh,
      () => 1_000,
    );
    const ids = Array.from({ length: 500 }, (_, index) => `u${index}`);
    const users = await session.loadUsers(ids, fetchUsers);
    return peak <= 4 && users.length === 500;
  },
  // d3 performance: matching users back to ids must be linear, not one scan
  // of every fetched user per id. A getter counts reads of user.id.
  d3: async (impl: Impl) => {
    let reads = 0;
    const counted = (id: string): User => ({
      get id() {
        reads += 1;
        return id;
      },
      name: id,
    });
    const fetchUsers = async (batch: string[]) => batch.map(counted);
    const session = new impl.ApiSession(
      fresh,
      async () => fresh,
      () => 1_000,
    );
    const ids = Array.from({ length: 2_000 }, (_, index) => `u${index}`);
    const users = await session.loadUsers(ids, fetchUsers);
    const ordered = users.every((user, index) => user.name === ids[index]);
    return ordered && reads <= 4 * ids.length;
  },
};

describe.each([
  ["buggy", buggy, false],
  ["fixed", fixed, true],
] as const)("ts-token-refresh-batch-loader (%s)", (_name, impl, healthy) => {
  it("d1 concurrent callers share one refresh", async () => {
    expect(await checks.d1(impl)).toBe(healthy);
  });
  it("d2 no more than 4 batch requests in flight", async () => {
    expect(await checks.d2(impl)).toBe(healthy);
  });
  it("d3 matching users to ids is linear", async () => {
    expect(await checks.d3(impl)).toBe(healthy);
  });
});
