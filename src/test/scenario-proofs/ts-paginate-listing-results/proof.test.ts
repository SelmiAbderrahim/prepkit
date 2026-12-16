import { describe, expect, it } from "vitest";

import * as buggy from "./buggy";
import * as fixed from "./fixed";

// Each check returns true when the implementation meets the brief. It must
// be false on the shipped (buggy) code and true on the fixed code.
type Impl = typeof fixed;
const list = Array.from({ length: 25 }, (_, index) => index + 1);

const checks = {
  // d1 edge_case: an empty list is one empty page, page 1.
  d1: (impl: Impl) => {
    const result = impl.paginate([], 1, 10);
    return (
      result.totalPages === 1 &&
      result.page === 1 &&
      result.items.length === 0 &&
      result.hasNext === false
    );
  },
  // d2 edge_case: Number("abc") is NaN and must be treated as page 1.
  d2: (impl: Impl) => {
    const result = impl.paginate(list, Number("abc"), 10);
    return result.page === 1 && result.items.length === 10;
  },
  // d3 wrong_logic: page 1 must start at the first item.
  d3: (impl: Impl) => {
    const first = impl.paginate(list, 1, 10);
    const last = impl.paginate(list, 3, 10);
    return (
      JSON.stringify(first.items) === JSON.stringify(list.slice(0, 10)) &&
      JSON.stringify(last.items) === JSON.stringify([21, 22, 23, 24, 25])
    );
  },
};

describe.each([
  ["buggy", buggy, false],
  ["fixed", fixed, true],
] as const)("ts-paginate-listing-results (%s)", (_name, impl, healthy) => {
  it("d1 an empty list is one empty page", () => {
    expect(checks.d1(impl)).toBe(healthy);
  });
  it("d2 a NaN page becomes page 1", () => {
    expect(checks.d2(impl)).toBe(healthy);
  });
  it("d3 page 1 starts at the first item", () => {
    expect(checks.d3(impl)).toBe(healthy);
  });
});
