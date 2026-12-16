import { describe, expect, it } from "vitest";

import { physicalUtilities } from "../../../scripts/lib/logical-properties.mjs";

describe("logical-properties guard (prompt 70 P3-1)", () => {
  it.each([
    ['<div className="ml-2" />', "ml-2"],
    ['cn("flex pr-[3px]")', "pr-[3px]"],
    ['"sm:text-left"', "text-left"],
    ['"absolute right-0 top-0"', "right-0"],
    ['"border-l border-pk-line"', "border-l"],
    ['"rounded-tr-pk"', "rounded-tr-pk"],
    ['"-ml-px"', "ml-px"],
    ["@apply float-right;", "float-right"],
  ])("flags %s", (source, token) => {
    expect(physicalUtilities(source).map((hit) => hit.token)).toEqual([token]);
  });

  it.each([
    '"ms-2 pe-4 text-start border-s rounded-e-pk start-0 end-0"',
    '"rtl:-scale-x-100 rtl:left-auto"',
    'const role = "ml-engineer";',
    "// keeps the address left to right",
    "/* the right column */",
    '"translate-x-1/2"',
  ])("allows %s", (source) => {
    expect(physicalUtilities(source)).toEqual([]);
  });
});
