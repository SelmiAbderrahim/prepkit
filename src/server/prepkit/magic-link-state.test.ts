import { describe, expect, it, vi } from "vitest";

import { readMagicLinkTokenState } from "./magic-link-state";

const TOKEN = "A".repeat(32);
const NOW = new Date("2026-09-26T12:00:00.000Z");

function fakeDb(result: unknown, reject = false) {
  const limit = reject
    ? vi.fn().mockRejectedValue(new Error("synthetic database failure"))
    : vi.fn().mockResolvedValue(result);
  const where = vi.fn(() => ({ limit }));
  const from = vi.fn(() => ({ where }));
  const select = vi.fn(() => ({ from }));
  return { db: { select }, select, from, where, limit };
}

describe("magic-link scanner-safe state lookup", () => {
  it("does not query malformed tokens", async () => {
    const fake = fakeDb([]);
    await expect(
      readMagicLinkTokenState("bad", { db: fake.db as never, now: NOW }),
    ).resolves.toBe("missing");
    expect(fake.select).not.toHaveBeenCalled();
  });

  it.each([
    [[], "missing"],
    [[{ expiresAt: new Date(NOW.getTime() + 1) }], "valid"],
    [[{ expiresAt: NOW }], "expired"],
  ] as const)("maps a sanitized row set to %s", async (rows, expected) => {
    const fake = fakeDb(rows);
    await expect(
      readMagicLinkTokenState(TOKEN, { db: fake.db as never, now: NOW }),
    ).resolves.toBe(expected);
    expect(fake.select).toHaveBeenCalledTimes(1);
    expect(fake.limit).toHaveBeenCalledWith(1);
  });

  it("fails closed to unavailable without returning database details", async () => {
    const fake = fakeDb([], true);
    await expect(
      readMagicLinkTokenState(TOKEN, { db: fake.db as never, now: NOW }),
    ).resolves.toBe("unavailable");
  });

  it("uses the current clock when one is not supplied", async () => {
    const fake = fakeDb([{ expiresAt: new Date("2099-01-01T00:00:00Z") }]);
    await expect(
      readMagicLinkTokenState(TOKEN, { db: fake.db as never }),
    ).resolves.toBe("valid");
  });
});
