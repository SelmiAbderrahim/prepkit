import { describe, expect, it } from "vitest";

import * as buggy from "./buggy";
import * as fixed from "./fixed";

// Each check returns true when the built query meets the brief. It must be
// false on the shipped (buggy) code and true on the fixed code. No database
// is needed: the checks read the SQL text and the bound values.
type Impl = typeof fixed;

const checks = {
  // d1 dropped_requirement: soft-deleted listings are never returned.
  d1: (impl: Impl) => {
    const { text } = impl.buildListingQuery({ orgId: "org-1" });
    return /WHERE org_id = \$1 AND deleted_at IS NULL/.test(text);
  },
  // d2 edge_case: % and _ in the search box are literal characters.
  d2: (impl: Impl) => {
    const { values } = impl.buildListingQuery({
      orgId: "org-1",
      search: "100%_off",
    });
    return values[1] === "%100\\%\\_off%";
  },
  // d3 wrong_logic: a listing must carry every selected tag (containment,
  // not overlap).
  d3: (impl: Impl) => {
    const { text } = impl.buildListingQuery({
      orgId: "org-1",
      tags: ["go", "remote"],
    });
    return /tags @> \$2::text\[\]/.test(text) && !text.includes("&&");
  },
  // d4 security: a sort value that merely contains an allowed column name
  // must not reach the SQL text.
  d4: (impl: Impl) => {
    const { text } = impl.buildListingQuery({
      orgId: "org-1",
      sort: "title, (SELECT pg_sleep(5))",
    });
    return !text.includes("pg_sleep") && /ORDER BY created_at DESC/.test(text);
  },
};

describe.each([
  ["buggy", buggy, false],
  ["fixed", fixed, true],
] as const)("ts-listing-search-sql-builder (%s)", (_name, impl, healthy) => {
  it("d1 soft-deleted rows are excluded", () => {
    expect(checks.d1(impl)).toBe(healthy);
  });
  it("d2 LIKE wildcards in the search are escaped", () => {
    expect(checks.d2(impl)).toBe(healthy);
  });
  it("d3 tags filter requires every tag", () => {
    expect(checks.d3(impl)).toBe(healthy);
  });
  it("d4 an unknown sort value never reaches the SQL", () => {
    expect(checks.d4(impl)).toBe(healthy);
  });
});
