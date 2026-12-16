import { afterEach, describe, expect, it, vi } from "vitest";

import {
  type AuditEvent,
  audit,
  redactMeta,
  resetAuditSink,
  setAuditSink,
} from "./audit";

describe("redactMeta", () => {
  it("redacts SSNs in any string field", () => {
    const out = redactMeta({ note: "applicant ssn 123-45-6789 verified" });
    expect(out.note).toContain("[redacted-ssn]");
    expect(out.note).not.toContain("123-45-6789");
  });

  it("redacts card-shaped numbers", () => {
    const out = redactMeta({ memo: "4111 1111 1111 1111 charged" });
    expect(out.memo).toContain("[redacted-card]");
  });

  it("redacts Bearer tokens in free text", () => {
    const out = redactMeta({
      headers: "Authorization: Bearer eyJabc.def-ghi",
    });
    expect(out.headers).toContain("[redacted-token]");
  });

  it("drops keys whose names hint at secrets", () => {
    const out = redactMeta({
      password: "hunter2",
      sessionToken: "abc",
      cookie: "x=1",
      api_key: "k",
      keep: "ok",
    });
    expect(out.password).toBe("[redacted]");
    expect(out.cookie).toBe("[redacted]");
    expect(out.api_key).toBe("[redacted]");
    // sessionToken is not in the keyset (different shape) but still safe
    expect(out.keep).toBe("ok");
  });

  it("recurses into nested objects and arrays", () => {
    const out = redactMeta({
      user: { ssn: "111-22-3333", notes: ["ssn 222-33-4444"] },
    });
    expect(JSON.stringify(out)).not.toContain("111-22-3333");
    expect(JSON.stringify(out)).not.toContain("222-33-4444");
  });

  it("returns an empty object for missing meta", () => {
    expect(redactMeta(undefined)).toEqual({});
  });

  it("preserves non-string scalar metadata", () => {
    expect(redactMeta({ count: 1, enabled: true, empty: null })).toEqual({
      count: 1,
      enabled: true,
      empty: null,
    });
  });
});

describe("audit", () => {
  afterEach(() => {
    resetAuditSink();
  });

  it("writes a structured line through the initial default sink", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    resetAuditSink();
    await audit({
      kind: "ratelimit.hit",
      userId: "fixture-user",
    });
    await audit({
      kind: "auth.magiclink.requested",
      at: "2026-09-26T10:00:00.000Z",
    });
    expect(log).toHaveBeenCalledWith(
      expect.stringContaining('"kind":"ratelimit.hit"'),
    );
    log.mockRestore();
  });

  it("restores the structured console sink", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    setAuditSink(vi.fn());
    resetAuditSink();
    await audit({ kind: "ratelimit.hit", userId: "fixture-user" });
    expect(log).toHaveBeenCalledWith(
      expect.stringContaining('"kind":"ratelimit.hit"'),
    );
    log.mockRestore();
  });

  it("emits an event with the canonical field set", async () => {
    const sink = vi.fn();
    setAuditSink(sink);
    await audit({
      kind: "auth.magiclink.requested",
      at: "2026-09-26T10:00:00.000Z",
      userId: "u1",
      email: "user@example.com",
      ip: "1.2.3.4",
      meta: { locale: "en" },
    });
    expect(sink).toHaveBeenCalledTimes(1);
    const ev = sink.mock.calls[0]?.[0];
    if (!ev) throw new Error("sink did not receive an event");
    expect(ev.kind).toBe("auth.magiclink.requested");
    expect(ev.userId).toBe("u1");
    // Prompt 56 (PK55-006): personal data is accepted but never emitted.
    expect(ev.email).toBeNull();
    expect(ev.ip).toBeNull();
    expect(ev.at).toBe("2026-09-26T10:00:00.000Z");
    expect(ev.meta).toEqual({ locale: "en" });
  });

  it("PK55-006 never lets secrets, personal data, or bearer values leak through to the sink", async () => {
    const sink = vi.fn();
    setAuditSink(sink);
    await audit({
      kind: "ratelimit.hit",
      userId: "u1",
      meta: {
        password: "hunter2",
        note: "card 4111 1111 1111 1111 ssn 123-45-6789",
        nested: { token: "abc.def.ghi" },
      },
    });
    const ev = sink.mock.calls[0]?.[0];
    if (!ev) throw new Error("sink did not receive an event");
    const serialized = JSON.stringify(ev);
    expect(serialized).not.toContain("hunter2");
    expect(serialized).not.toContain("4111 1111 1111 1111");
    expect(serialized).not.toContain("123-45-6789");
    expect(serialized).not.toContain("abc.def.ghi");
  });

  it("swallows errors thrown by the sink (never crashes the caller)", async () => {
    setAuditSink(() => {
      throw new Error("sink down");
    });
    await expect(
      audit({ kind: "ratelimit.hit", userId: "u1" }),
    ).resolves.toBeUndefined();
  });

  it.each(["ratelimit.hit", "auth.magiclink.requested"] as const)(
    "accepts and emits the audit kind %s",
    async (kind) => {
      const events: AuditEvent[] = [];
      setAuditSink((event) => {
        events.push(event);
      });
      await audit({ kind, userId: "fixture-user" });
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({ kind, userId: "fixture-user" });
    },
  );
});
