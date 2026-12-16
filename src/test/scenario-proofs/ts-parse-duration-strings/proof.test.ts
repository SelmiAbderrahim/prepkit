import { describe, expect, it } from "vitest";

import * as buggy from "./buggy";
import * as fixed from "./fixed";

// Proofs cover the defects in the starting code (before phase 1). Each
// check is false on the shipped code and true on the fixed code.
type Impl = typeof fixed;

const throws = (run: () => unknown) => {
  try {
    run();
    return false;
  } catch {
    return true;
  }
};

const checks = {
  // d1 wrong_logic: text the pattern cannot read must not be skipped.
  // "1.5h" is silently read as 5 hours; "1h30" drops the trailing 30.
  d1: (impl: Impl) =>
    throws(() => impl.parseDuration("1.5h")) &&
    throws(() => impl.parseDuration("1h30")) &&
    throws(() => impl.parseDuration("10x5m")) &&
    impl.parseDuration("1h30m") === 5_400_000,
  // d2 edge_case: "0s" is a valid zero duration; an empty string is not.
  d2: (impl: Impl) =>
    !throws(() => impl.parseDuration("0s")) &&
    impl.parseDuration("0s") === 0 &&
    throws(() => impl.parseDuration("")),
};

describe.each([
  ["buggy", buggy, false],
  ["fixed", fixed, true],
] as const)("ts-parse-duration-strings (%s)", (_name, impl, healthy) => {
  it("d1 unreadable text is rejected, not skipped", () => {
    expect(checks.d1(impl)).toBe(healthy);
  });
  it("d2 0s parses to 0", () => {
    expect(checks.d2(impl)).toBe(healthy);
  });
});
