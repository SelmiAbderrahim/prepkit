import { afterEach, describe, expect, it, vi } from "vitest";

import {
  INTERVIEW_DATE_MAX_DAYS,
  datedPlan,
  interviewDay,
  jobPostText,
} from "./jobs";

/** Prompt 67 V.11 hardening: bounded interview dates and whole-text secret checks. */
afterEach(() => vi.useRealTimers());

describe("interview date bound", () => {
  it("accepts real days from yesterday to about a year ahead", () => {
    vi.useFakeTimers({ now: new Date("2026-12-13T12:00:00Z") });
    for (const day of ["2026-12-12", "2026-12-13", "2027-06-30", "2027-12-14"])
      expect(interviewDay.safeParse(day).success, day).toBe(true);
    for (const day of [
      "2026-12-11",
      "2027-12-15",
      "9999-12-31",
      "2027-02-30",
      "2026-13-01",
    ])
      expect(interviewDay.safeParse(day).success, day).toBe(false);
  });

  it("caps a stored far-future date to a bounded plan", () => {
    const plan = datedPlan({
      today: "2026-12-13",
      interviewDate: "9999-12-31",
      gaps: [],
    } as never);
    expect(plan.length).toBeLessThanOrEqual(INTERVIEW_DATE_MAX_DAYS);
  });
});

describe("pasted text secret check", () => {
  it("finds a key that straddles character 12,000", () => {
    const key = `sk-or-v1-${"ab".repeat(32)}`;
    const post = `${"Build reliable APIs. ".repeat(600).slice(0, 11_990)}${key} more text`;
    expect(post.length).toBeGreaterThan(12_000);
    expect(jobPostText.safeParse(post).success).toBe(false);
    expect(jobPostText.safeParse(post.replace(key, "")).success).toBe(true);
  });
});
