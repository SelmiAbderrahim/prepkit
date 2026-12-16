import { describe, expect, it, vi } from "vitest";

import { createBatchedAnnouncer } from "./live-announcer";

function controlledAnnouncer(
  overrides: { minChars?: number; maxChars?: number } = {},
) {
  const flushed: string[] = [];
  const timers = new Map<number, () => void>();
  let nextTimer = 0;
  const announcer = createBatchedAnnouncer({
    onFlush: (text) => flushed.push(text),
    setTimer: (callback, milliseconds) => {
      expect(milliseconds).toBe(1500);
      const id = ++nextTimer;
      timers.set(id, callback);
      return id;
    },
    clearTimer: (handle) => timers.delete(handle as number),
    ...overrides,
  });
  return {
    announcer,
    flushed,
    runTimer() {
      const pending = [...timers.values()];
      timers.clear();
      for (const callback of pending) callback();
    },
    timers,
  };
}

describe("createBatchedAnnouncer", () => {
  it("releases Latin, CJK, Arabic, and line boundaries from cumulative text", () => {
    for (const [reply, expected] of [
      ["First sentence.", "First sentence."],
      ["次の質問？", "次の質問？"],
      ["سؤال آخر؟", "سؤال آخر؟"],
      ["Line one\n", "Line one"],
    ] as const) {
      const { announcer, flushed } = controlledAnnouncer({ minChars: 4 });
      announcer.push(reply);
      expect(flushed).toEqual([expected]);
    }
  });

  it("waits below the minimum and flushes pending text after 1.5 seconds", () => {
    const { announcer, flushed, runTimer, timers } = controlledAnnouncer();

    announcer.push("Short.");
    expect(flushed).toEqual([]);
    expect(timers.size).toBe(1);
    runTimer();
    expect(flushed).toEqual(["Short."]);
  });

  it("caps a pending batch at 280 characters", () => {
    const { announcer, flushed, timers } = controlledAnnouncer();
    const longReply = "x".repeat(280);

    announcer.push(longReply);

    expect(flushed).toEqual([longReply]);
    expect(timers.size).toBe(0);
  });

  it("finishes a tail, ignores whitespace, and resets without speaking", () => {
    const onFlush = vi.fn();
    const { announcer, timers } = controlledAnnouncer();
    const direct = createBatchedAnnouncer({
      onFlush,
      setTimer: (callback) => {
        timers.set(99, callback);
        return 99;
      },
      clearTimer: (handle) => timers.delete(handle as number),
    });

    direct.push("   ");
    expect(timers.size).toBe(0);
    direct.push("A final unfinished thought");
    direct.finish();
    expect(onFlush).toHaveBeenCalledWith("A final unfinished thought");

    direct.push("This pending reply is discarded");
    direct.reset();
    expect(timers.size).toBe(0);
    expect(onFlush).toHaveBeenCalledTimes(1);

    announcer.reset();
  });

  it("starts a fresh batch when regenerate replaces the reply", () => {
    const { announcer, flushed, runTimer } = controlledAnnouncer();

    announcer.push("Old partial answer");
    announcer.push("Replacement answer starts here");
    runTimer();

    expect(flushed).toEqual(["Replacement answer starts here"]);
  });
});
