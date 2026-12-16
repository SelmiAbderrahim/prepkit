import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import * as buggy from "./buggy";
import * as fixed from "./fixed";

// Each check returns true when the module meets the brief. It must be false
// on the shipped (buggy) module and true on the fixed module.
//
// d3 and d4 are about the module's own in-source tests. The proof reads the
// `if (import.meta.vitest) { ... }` block from each module's source and runs
// it with a deliberately broken implementation injected. A test that still
// passes on a broken implementation cannot catch the bug it claims to cover.
type Impl = typeof fixed;
type Results = Map<string, boolean>;

function runShippedTests(
  file: string,
  formatMinor: Impl["formatMinor"],
  splitEvenly: Impl["splitEvenly"],
): Results {
  const source = readFileSync(new URL(file, import.meta.url), "utf8");
  const header = source.indexOf(
    "const { describe, it, expect } = import.meta.vitest;",
  );
  const body = source.slice(
    source.indexOf("\n", header) + 1,
    source.lastIndexOf("}"),
  );
  const results: Results = new Map();
  const fakeDescribe = (_name: string, run: () => void) => run();
  const fakeIt = (name: string, run: () => void) => {
    try {
      run();
      results.set(name, true);
    } catch {
      results.set(name, false);
    }
  };
  new Function("describe", "it", "expect", "formatMinor", "splitEvenly", body)(
    fakeDescribe,
    fakeIt,
    expect,
    formatMinor,
    splitEvenly,
  );
  return results;
}

// Broken references, built on the fixed helpers so only one thing is wrong.
const signDropped: Impl["formatMinor"] = (amount) =>
  fixed.formatMinor(Math.abs(amount));
const unitLosing: Impl["splitEvenly"] = (amount, parts) =>
  Array.from({ length: parts }, () => Math.floor(amount / parts));

// A shipped test is useful when it passes on a correct implementation and
// fails on the broken one.
function catches(file: string, test: string, broken: Partial<Impl>) {
  const onCorrect = runShippedTests(file, fixed.formatMinor, fixed.splitEvenly);
  const onBroken = runShippedTests(
    file,
    broken.formatMinor ?? fixed.formatMinor,
    broken.splitEvenly ?? fixed.splitEvenly,
  );
  return onCorrect.get(test) === true && onBroken.get(test) === false;
}

const checks = {
  // d1 edge_case: amounts between -1 and -99 keep their minus sign.
  d1: (impl: Impl) =>
    impl.formatMinor(-5) === "-0.05" &&
    impl.formatMinor(-99) === "-0.99" &&
    impl.formatMinor(-100) === "-1.00",
  // d2 wrong_logic: the shares add up to the amount, leftovers first.
  d2: (impl: Impl) =>
    JSON.stringify(impl.splitEvenly(1000, 3)) === "[334,333,333]" &&
    JSON.stringify(impl.splitEvenly(7, 4)) === "[2,2,2,1]",
  // d3 untestable_test: the sign test must fail when the sign is dropped.
  d3: (file: string) =>
    catches(file, "keeps the sign of negative amounts", {
      formatMinor: signDropped,
    }),
  // d4 untestable_test: the total test must fail when units are lost.
  d4: (file: string) =>
    catches(file, "never loses a minor unit", { splitEvenly: unitLosing }),
};

describe.each([
  ["buggy", buggy, false],
  ["fixed", fixed, true],
] as const)("ts-minor-unit-money-tests (%s)", (name, impl, healthy) => {
  const file = `./${name}.ts`;
  it("d1 small negative amounts keep their sign", () => {
    expect(checks.d1(impl)).toBe(healthy);
  });
  it("d2 shares add up to the amount", () => {
    expect(checks.d2(impl)).toBe(healthy);
  });
  it("d3 the sign test fails on a sign-dropping implementation", () => {
    expect(checks.d3(file)).toBe(healthy);
  });
  it("d4 the total test fails on a unit-losing implementation", () => {
    expect(checks.d4(file)).toBe(healthy);
  });
});
