import { describe, expect, it, vi } from "vitest";

import { runExclusive } from "./exclusive-action";

describe("exclusive client mutations", () => {
  it("rejects a replay while pending and unlocks after success", async () => {
    const lock = { current: false };
    let finish!: (value: string) => void;
    const action = vi.fn(
      () =>
        new Promise<string>((resolve) => {
          finish = resolve;
        }),
    );
    const first = runExclusive(lock, action);
    await expect(runExclusive(lock, action)).resolves.toBeUndefined();
    expect(action).toHaveBeenCalledOnce();
    finish("done");
    await expect(first).resolves.toBe("done");
    await expect(runExclusive(lock, async () => "again")).resolves.toBe(
      "again",
    );
  });

  it("unlocks after failure", async () => {
    const lock = { current: false };
    await expect(
      runExclusive(lock, async () => Promise.reject(new Error("synthetic"))),
    ).rejects.toThrow("synthetic");
    expect(lock.current).toBe(false);
  });
});
