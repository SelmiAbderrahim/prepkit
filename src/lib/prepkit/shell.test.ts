import { describe, expect, it } from "vitest";

import { isLocaleRoot } from "./navigation";
import {
  MAX_RETURN_PATH_LENGTH,
  MEMBER_SECTIONS,
  SEARCH_QUERY_MAX_LENGTH,
  authFlowHref,
  categoryNav,
  homePathFor,
  isMemberSection,
  landingPathFor,
  localizedHref,
  registryMessageKey,
  safeReturnPath,
  searchHref,
} from "./shell";

describe("PrepKit shell routing policy", () => {
  it("recognises only declared member sections", () => {
    for (const section of MEMBER_SECTIONS)
      expect(isMemberSection(section)).toBe(true);
    expect(isMemberSection("billing-admin")).toBe(false);
  });

  it("lands on the validated destination, or the member overview", () => {
    expect(homePathFor("ar")).toBe("/ar/member");
    expect(landingPathFor(null, "en")).toBe("/en/member");
    expect(landingPathFor("/en/listings/demo?save=1", "en")).toBe(
      "/en/listings/demo?save=1",
    );
  });

  it.each([
    [undefined, null],
    [42, null],
    ["", null],
    ["https://evil.invalid/en/member", null],
    ["//evil.invalid/en/member", null],
    ["/en\\member", null],
    ["/en/member\n", null],
    ["/api/private", null],
    ["/en/_next/static", null],
    ["/en/sign-in", null],
    ["/en/sign-in/sent", null],
    ["/en/sign-out", null],
    ["/en/session-expired", null],
    ["/member/settings#ignored", "/ar/member/settings"],
    ["/de/search?q=%E2%9C%93#ignored", "/de/search?q=%E2%9C%93"],
    ["/search?q=a%20b", "/ar/search?q=a%20b"],
    ["/plain", "/ar/plain"],
  ])("validates return path %#", (raw, expected) => {
    expect(safeReturnPath(raw, "ar")).toBe(expected);
  });

  it("rejects return paths that exceed either length bound", () => {
    expect(
      safeReturnPath(`/${"x".repeat(MAX_RETURN_PATH_LENGTH)}`, "en"),
    ).toBeNull();
    const encoded = `/search?q=${"✓".repeat(100)}`;
    expect(encoded.length).toBeLessThan(MAX_RETURN_PATH_LENGTH);
    expect(safeReturnPath(encoded, "en")).toBeNull();
  });

  it("builds auth, locale, and search URLs deterministically", () => {
    expect(authFlowHref("en", "/sign-in", null)).toBe("/en/sign-in");
    expect(
      authFlowHref("ar", "/sign-in", "/ar/member?a=1", { reason: "expired" }),
    ).toBe("/ar/sign-in?reason=expired&next=%2Far%2Fmember%3Fa%3D1");
    expect(localizedHref("/en/search", "q=graph", "ar")).toBe(
      "/ar/search?q=graph",
    );
    expect(localizedHref("/en", "?q=graph", "de")).toBe("/de?q=graph");
    expect(searchHref("en", {})).toBe("/en/search");
    expect(
      searchHref("en", {
        q: `  ${"x".repeat(SEARCH_QUERY_MAX_LENGTH + 4)}  `,
        category: "algorithms",
        topic: undefined,
      }),
    ).toBe(
      `/en/search?q=${"x".repeat(SEARCH_QUERY_MAX_LENGTH)}&category=algorithms`,
    );
  });

  it("recognises only a locale root when deciding whether the shell duplicates search", () => {
    expect(isLocaleRoot("/en")).toBe(true);
    expect(isLocaleRoot("/ar/?campaign=one#hero")).toBe(true);
    expect(isLocaleRoot("/english")).toBe(false);
    expect(isLocaleRoot("/en/search")).toBe(false);
  });

  it("derives sorted top-level category navigation and relative keys", () => {
    const items = categoryNav();
    expect(items.length).toBeGreaterThan(1);
    expect(items.every((item) => !item.nameKey.startsWith("other."))).toBe(
      true,
    );
    expect(registryMessageKey("prepkit.registries.categories.algorithms")).toBe(
      "categories.algorithms",
    );
    expect(registryMessageKey("custom.key")).toBe("custom.key");
  });
});
