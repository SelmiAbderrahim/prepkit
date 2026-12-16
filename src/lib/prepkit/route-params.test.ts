import { describe, expect, it } from "vitest";

import {
  invalidParamTarget,
  lastPageHref,
  routeParamRule,
} from "./route-params";

const target = (url: string) => {
  const parsed = new URL(url, "http://x");
  return invalidParamTarget(parsed.pathname, parsed.search);
};

describe("route parameter schemas (prompt 70 P1-5)", () => {
  it("matches each reading route in every locale and nothing else", () => {
    expect(routeParamRule("/en/search")?.id).toBe("search");
    expect(routeParamRule("/ar/search/")?.id).toBe("search");
    expect(routeParamRule("/ja/categories/system-design")?.id).toBe("search");
    expect(routeParamRule("/de/types/book")?.id).toBe("search");
    expect(routeParamRule("/fr/questions")?.id).toBe("questions");
    expect(routeParamRule("/en/companies/ai-policies")?.id).toBe("aiPolicies");
    expect(routeParamRule("/en/ai-rounds")?.id).toBe("aiRounds");
    expect(routeParamRule("/en/member/saved")?.id).toBe("memberSaved");
    expect(routeParamRule("/en/member/interviews/history")?.id).toBe(
      "practiceHistory",
    );
    for (const path of ["/en", "/en/listings/x", "/search", "/en/searchx"])
      expect(routeParamRule(path), path).toBeNull();
  });

  it("leaves valid URLs alone", () => {
    for (const url of [
      "/en/search",
      "/en/search?q=python&topic=algorithms&topic=arrays&sort=newest&page=2",
      "/en/search?kind=roadmap&q=sql",
      "/en/questions?page=3",
      "/en/member/saved?type=listing&page=2",
      "/en/companies/ai-policies?policy=unknown",
      "/en/ai-rounds?mode=review",
    ])
      expect(target(url), url).toBeNull();
  });

  it("drops invalid values with everything else kept", () => {
    expect(target("/en/search?q=go&page=abc")).toBe("/en/search?q=go");
    expect(target("/en/search?topic=algorithms&topic=nope")).toBe(
      "/en/search?topic=algorithms",
    );
    expect(target("/en/search?sort=random&q=x")).toBe("/en/search?q=x");
    expect(target("/en/search?page=0")).toBe("/en/search");
    expect(target("/en/search?page=-1")).toBe("/en/search");
    expect(target("/en/search?page=2.5")).toBe("/en/search");
    expect(target("/en/member/saved?page=abc")).toBe("/en/member/saved");
    expect(target("/en/member/saved?type=nope&page=2")).toBe(
      "/en/member/saved?page=2",
    );
    expect(target("/en/ai-rounds?mode=live")).toBe("/en/ai-rounds");
  });

  it("drops empty and oversized values", () => {
    expect(target("/en/search?q=&topic=")).toBe("/en/search");
    expect(target(`/en/search?q=${"a".repeat(641)}`)).toBe("/en/search");
    expect(target(`/en/search?q=${"a".repeat(640)}`)).toBeNull();
    expect(target(`/en/search?cursor=${"a".repeat(2001)}`)).toBe("/en/search");
    expect(
      target(`/en/member/interviews/history?cursor=${"a".repeat(201)}`),
    ).toBe("/en/member/interviews/history");
    expect(target("/en/search?page=99999")).toBe("/en/search");
  });

  it("keeps the first of a repeated single value and drops exact repeats", () => {
    expect(target("/en/search?sort=newest&sort=checked")).toBe(
      "/en/search?sort=newest",
    );
    expect(target("/en/search?page=2&page=3")).toBe("/en/search?page=2");
    expect(target("/en/search?topic=arrays&topic=arrays")).toBe(
      "/en/search?topic=arrays",
    );
  });

  it("ignores unknown parameters without echoing a change", () => {
    expect(target("/en/search?utm_source=x&q=go")).toBeNull();
    expect(target("/en/search?utm_source=x&page=abc")).toBe(
      "/en/search?utm_source=x",
    );
  });

  it("drops the retired rev pin wherever it appears (P1-4)", () => {
    expect(target("/en/search?page=2&rev=1765700000000")).toBe(
      "/en/search?page=2",
    );
    expect(target("/en/search?rev=abc")).toBe("/en/search");
    expect(target("/ar/categories/system-design?page=3&rev=9")).toBe(
      "/ar/categories/system-design?page=3",
    );
  });
});

describe("last valid page (prompt 70 P1-5)", () => {
  it("is a redirect only past the last page", () => {
    expect(lastPageHref("/en/search", "q=go&page=999", 7)).toBe(
      "/en/search?q=go&page=7",
    );
    expect(lastPageHref("/en/search", "page=7", 7)).toBeNull();
    expect(lastPageHref("/en/search", "page=2", 1)).toBe("/en/search");
    expect(lastPageHref("/en/search", "q=x&page=3", 0)).toBe("/en/search?q=x");
    expect(lastPageHref("/en/search", "q=x", 3)).toBeNull();
  });
});
