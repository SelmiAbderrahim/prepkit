import { afterEach, describe, expect, it } from "vitest";

import {
  ANONYMOUS_STATE_KINDS,
  ANONYMOUS_STATE_MAX_CHARS,
  ANONYMOUS_STATE_TTL_MS,
  CONSUMED_LINKS_KEY,
  PREPKIT_STORAGE_PREFIX,
  SIGN_IN_EMAIL_KEY,
  clearAnonymousState,
  clearInterviewTabKey,
  clearSessionScopedState,
  containsSecretShape,
  listAnonymousState,
  markLinkConsumed,
  readAnonymousHandoff,
  readAnonymousState,
  readSignInEmail,
  rememberSignInEmail,
  saveAnonymousHandoff,
  saveAnonymousState,
  wasLinkConsumed,
} from "./anonymous-state";

const NOW = Date.parse("2026-09-26T12:00:00.000Z");

class MemoryStorage implements Storage {
  values = new Map<string, string>();
  get length() {
    return this.values.size;
  }
  clear() {
    this.values.clear();
  }
  getItem(key: string) {
    return this.values.get(key) ?? null;
  }
  key(index: number) {
    return [...this.values.keys()][index] ?? null;
  }
  removeItem(key: string) {
    this.values.delete(key);
  }
  setItem(key: string, value: string) {
    this.values.set(key, value);
  }
}

afterEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

describe("anonymous work continuity", () => {
  it("saves, lists, reads, and selectively clears every allowed kind", () => {
    const storage = new MemoryStorage();
    for (const kind of ANONYMOUS_STATE_KINDS) {
      expect(saveAnonymousState(kind, { kind }, { storage, now: NOW })).toBe(
        true,
      );
      expect(readAnonymousState(kind, { storage, now: NOW })).toEqual({ kind });
    }
    expect(listAnonymousState({ storage, now: NOW })).toEqual(
      ANONYMOUS_STATE_KINDS,
    );
    clearAnonymousState("favoritesDraft", { storage });
    expect(listAnonymousState({ storage, now: NOW })).toEqual([
      "searchFilters",
      "interviewDraft",
    ]);
    clearAnonymousState(undefined, { storage });
    expect(listAnonymousState({ storage, now: NOW })).toEqual([]);
  });

  it("uses the current clock by default", () => {
    const storage = new MemoryStorage();
    expect(
      saveAnonymousState("searchFilters", { q: "graph" }, { storage }),
    ).toBe(true);
    expect(readAnonymousState("searchFilters", { storage })).toEqual({
      q: "graph",
    });
  });

  it("expires old/future/corrupt envelopes and removes them", () => {
    const storage = new MemoryStorage();
    const key = `${PREPKIT_STORAGE_PREFIX}anon.v1.searchFilters`;
    for (const raw of [
      JSON.stringify({ savedAt: NOW - ANONYMOUS_STATE_TTL_MS - 1, value: 1 }),
      JSON.stringify({ savedAt: NOW + 60_001, value: 1 }),
      JSON.stringify({ savedAt: "not-a-number", value: 1 }),
      "{broken",
    ]) {
      storage.setItem(key, raw);
      expect(
        readAnonymousState("searchFilters", { storage, now: NOW }),
      ).toBeNull();
      expect(storage.getItem(key)).toBeNull();
    }
    expect(
      readAnonymousState("searchFilters", { storage, now: NOW }),
    ).toBeNull();
    storage.setItem(key, JSON.stringify({ savedAt: NOW }));
    expect(
      readAnonymousState("searchFilters", { storage, now: NOW }),
    ).toBeNull();

    const brokenCleanup = new MemoryStorage();
    brokenCleanup.setItem(key, "{broken");
    brokenCleanup.removeItem = () => {
      throw new Error("blocked");
    };
    expect(
      readAnonymousState("searchFilters", { storage: brokenCleanup, now: NOW }),
    ).toBeNull();
  });

  it("refuses secrets, oversized state, cycles, absent storage, and storage failures", () => {
    expect(containsSecretShape(`sk-${"a".repeat(20)}`)).toBe(true);
    expect(containsSecretShape(`Bearer ${"a".repeat(20)}`)).toBe(true);
    expect(containsSecretShape(`AIza${"a".repeat(24)}`)).toBe(true);
    expect(containsSecretShape(`ghp_${"a".repeat(24)}`)).toBe(true);
    expect(containsSecretShape("ordinary draft")).toBe(false);
    expect(
      saveAnonymousState("interviewDraft", `sk-${"a".repeat(20)}`, {
        storage: new MemoryStorage(),
      }),
    ).toBe(false);
    expect(
      saveAnonymousState(
        "interviewDraft",
        "x".repeat(ANONYMOUS_STATE_MAX_CHARS),
        { storage: new MemoryStorage() },
      ),
    ).toBe(false);
    const cycle: Record<string, unknown> = {};
    cycle.self = cycle;
    expect(
      saveAnonymousState("interviewDraft", cycle, {
        storage: new MemoryStorage(),
      }),
    ).toBe(false);
    expect(saveAnonymousState("interviewDraft", {}, { storage: null })).toBe(
      false,
    );
    const broken = new MemoryStorage();
    broken.setItem = () => {
      throw new Error("quota");
    };
    expect(saveAnonymousState("interviewDraft", {}, { storage: broken })).toBe(
      false,
    );
    expect(readAnonymousState("interviewDraft", { storage: null })).toBeNull();
    clearAnonymousState(undefined, { storage: null });
    const brokenRemove = new MemoryStorage();
    brokenRemove.removeItem = () => {
      throw new Error("blocked");
    };
    expect(() =>
      clearAnonymousState(undefined, { storage: brokenRemove }),
    ).not.toThrow();
  });

  it("fails closed when browser storage getters throw", () => {
    const localDescriptor = Object.getOwnPropertyDescriptor(
      window,
      "localStorage",
    );
    const sessionDescriptor = Object.getOwnPropertyDescriptor(
      window,
      "sessionStorage",
    );
    Object.defineProperty(window, "localStorage", {
      configurable: true,
      get: () => {
        throw new Error("blocked");
      },
    });
    expect(saveAnonymousState("searchFilters", {})).toBe(false);
    Object.defineProperty(window, "sessionStorage", {
      configurable: true,
      get: () => {
        throw new Error("blocked");
      },
    });
    expect(readSignInEmail()).toBeNull();
    if (localDescriptor)
      Object.defineProperty(window, "localStorage", localDescriptor);
    if (sessionDescriptor)
      Object.defineProperty(window, "sessionStorage", sessionDescriptor);
  });

  it("clears only PrepKit session keys and handles inaccessible storage", () => {
    const storage = new MemoryStorage();
    storage.setItem(`${PREPKIT_STORAGE_PREFIX}provider`, "synthetic");
    storage.setItem("unrelated", "keep");
    clearSessionScopedState(storage);
    expect(storage.getItem(`${PREPKIT_STORAGE_PREFIX}provider`)).toBeNull();
    expect(storage.getItem("unrelated")).toBe("keep");
    clearSessionScopedState(null);

    const broken = new MemoryStorage();
    Object.defineProperty(broken, "length", {
      get: () => {
        throw new Error("blocked");
      },
    });
    expect(() => clearSessionScopedState(broken)).not.toThrow();
  });

  it("remembers the sign-in address per tab without throwing", () => {
    const storage = new MemoryStorage();
    rememberSignInEmail("fixture@example.invalid", storage);
    expect(storage.getItem(SIGN_IN_EMAIL_KEY)).toBe("fixture@example.invalid");
    expect(readSignInEmail(storage)).toBe("fixture@example.invalid");
    expect(readSignInEmail(null)).toBeNull();
    const broken = new MemoryStorage();
    broken.setItem = () => {
      throw new Error("blocked");
    };
    broken.getItem = () => {
      throw new Error("blocked");
    };
    expect(() =>
      rememberSignInEmail("x@example.invalid", broken),
    ).not.toThrow();
    expect(readSignInEmail(broken)).toBeNull();
  });

  it("deduplicates and caps consumed-link fingerprints", () => {
    const storage = new MemoryStorage();
    for (let index = 0; index < 25; index += 1)
      markLinkConsumed(`fp-${index}`, storage);
    markLinkConsumed("fp-24", storage);
    expect(wasLinkConsumed("fp-24", storage)).toBe(true);
    expect(wasLinkConsumed("fp-0", storage)).toBe(false);
    expect(
      JSON.parse(storage.getItem(CONSUMED_LINKS_KEY) ?? "[]"),
    ).toHaveLength(20);
    storage.setItem(CONSUMED_LINKS_KEY, "not-json");
    expect(wasLinkConsumed("fp-24", storage)).toBe(false);
    storage.setItem(CONSUMED_LINKS_KEY, JSON.stringify({ value: "not-array" }));
    expect(wasLinkConsumed("fp-24", storage)).toBe(false);
    storage.setItem(CONSUMED_LINKS_KEY, JSON.stringify([1, "ok", null]));
    expect(wasLinkConsumed("ok", storage)).toBe(true);
    expect(wasLinkConsumed("ok", null)).toBe(false);
    markLinkConsumed("ignored", null);
    const brokenWrite = new MemoryStorage();
    brokenWrite.setItem = () => {
      throw new Error("blocked");
    };
    expect(() => markLinkConsumed("ignored", brokenWrite)).not.toThrow();
  });
});

describe("same-tab handoff for the landing answer (prompt 61)", () => {
  const key = `${PREPKIT_STORAGE_PREFIX}anon.v1.interviewDraft`;
  const value = { answer: "kept" };
  afterEach(() => clearAnonymousState());

  function blocked() {
    const storage = new MemoryStorage();
    storage.setItem = () => {
      throw new Error("blocked");
    };
    return storage;
  }

  it("writes the cross-tab envelope and a same-tab mirror", () => {
    const storage = new MemoryStorage();
    const session = new MemoryStorage();
    expect(
      saveAnonymousHandoff("interviewDraft", value, {
        storage,
        session,
        now: NOW,
      }),
    ).toBe("saved");
    expect(storage.getItem(key)).toBe(session.getItem(key));
    expect(
      readAnonymousHandoff("interviewDraft", { storage, session, now: NOW }),
    ).toEqual(value);
    // The cross-tab copy is gone (another tab consumed it): the mirror stays.
    storage.removeItem(key);
    expect(
      readAnonymousHandoff("interviewDraft", { storage, session, now: NOW }),
    ).toEqual(value);
    clearAnonymousState("interviewDraft", { storage, session });
    expect(session.getItem(key)).toBeNull();
    expect(
      readAnonymousHandoff("interviewDraft", { storage, session, now: NOW }),
    ).toBeNull();
  });

  it("falls back to this tab, then to memory, and reports how far it got", () => {
    const session = new MemoryStorage();
    expect(
      saveAnonymousHandoff("interviewDraft", value, {
        storage: blocked(),
        session,
        now: NOW,
      }),
    ).toBe("tab");
    clearAnonymousState("interviewDraft", { storage: null, session });
    expect(
      saveAnonymousHandoff("interviewDraft", value, {
        storage: null,
        session: blocked(),
        now: NOW,
      }),
    ).toBe("memory");
    expect(
      readAnonymousHandoff("interviewDraft", {
        storage: null,
        session: null,
        now: NOW,
      }),
    ).toEqual(value);
    // Memory follows the same expiry as storage.
    expect(
      readAnonymousHandoff("interviewDraft", {
        storage: null,
        session: null,
        now: NOW + ANONYMOUS_STATE_TTL_MS + 1,
      }),
    ).toBeNull();
    expect(
      readAnonymousHandoff("interviewDraft", {
        storage: null,
        session: null,
        now: NOW,
      }),
    ).toBeNull();
  });

  it("refuses secret-shaped, oversized and unserializable values everywhere", () => {
    const storage = new MemoryStorage();
    const session = new MemoryStorage();
    const cycle: Record<string, unknown> = {};
    cycle.self = cycle;
    for (const bad of [
      { answer: `sk-${"a".repeat(20)}` },
      "x".repeat(ANONYMOUS_STATE_MAX_CHARS),
      cycle,
    ])
      expect(
        saveAnonymousHandoff("interviewDraft", bad, { storage, session }),
      ).toBe("refused");
    expect(storage.length + session.length).toBe(0);
    expect(
      readAnonymousHandoff("interviewDraft", { storage: null, session: null }),
    ).toBeNull();
  });

  it("drops an expired or corrupt mirror", () => {
    const session = new MemoryStorage();
    session.setItem(key, "{broken");
    expect(
      readAnonymousHandoff("interviewDraft", {
        storage: null,
        session,
        now: NOW,
      }),
    ).toBeNull();
    expect(session.getItem(key)).toBeNull();
    session.setItem(
      key,
      JSON.stringify({ savedAt: NOW - ANONYMOUS_STATE_TTL_MS - 1, value }),
    );
    expect(
      readAnonymousHandoff("interviewDraft", {
        storage: null,
        session,
        now: NOW,
      }),
    ).toBeNull();
  });

  it("uses the browser storages by default", () => {
    expect(saveAnonymousHandoff("interviewDraft", value)).toBe("saved");
    expect(sessionStorage.getItem(key)).toBe(localStorage.getItem(key));
    expect(readAnonymousHandoff("interviewDraft")).toEqual(value);
    clearAnonymousState();
    expect(sessionStorage.getItem(key)).toBeNull();
    expect(readAnonymousHandoff("interviewDraft")).toBeNull();
  });
});

describe("session end in another tab (prompt 67)", () => {
  it("removes job and drill drafts with the kept key and keeps practice work", () => {
    const storage = new MemoryStorage();
    storage.setItem("prepkit.byok.tab", "{}");
    storage.setItem("prepkit.job.draft.member", "{}");
    storage.setItem("prepkit.job.resume.member", "resume");
    storage.setItem("prepkit.drill.member.drill-1", '{"answer":"mine"}');
    storage.setItem("prepkit.practice.work", "{}");
    clearInterviewTabKey(storage);
    expect([...storage.values.keys()]).toEqual(["prepkit.practice.work"]);
  });
});
