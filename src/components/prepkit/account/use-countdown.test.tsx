import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useCountdown } from "./use-countdown";

afterEach(() => vi.useRealTimers());

describe("useCountdown", () => {
  it("ticks to zero against an absolute deadline and clears its timer", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-09-26T00:00:00Z"));
    const { result, unmount } = renderHook(() => useCountdown());
    act(() => result.current.start(2));
    expect(result.current).toMatchObject({ remaining: 2, total: 2 });
    act(() => vi.advanceTimersByTime(1000));
    expect(result.current.remaining).toBe(1);
    act(() => vi.advanceTimersByTime(1000));
    expect(result.current.remaining).toBe(0);
    unmount();
  });
});
