import { describe, expect, it } from "vitest";

import {
  PREPKIT_PATH_HEADER_MAX_LENGTH,
  anonymousPrivateRedirect,
  requestPathHeaderValue,
} from "./request-path";

describe("PrepKit middleware request paths", () => {
  it("forwards bounded path and query without truncation", () => {
    expect(requestPathHeaderValue("/en/search", "?q=graph")).toBe(
      "/en/search?q=graph",
    );
    expect(
      requestPathHeaderValue(
        `/${"x".repeat(PREPKIT_PATH_HEADER_MAX_LENGTH)}`,
        "",
      ),
    ).toBeNull();
  });

  it.each(["better-auth.session_token", "__Secure-better-auth.session_token"])(
    "keeps private requests with %s for server validation",
    (name) =>
      expect(anonymousPrivateRedirect("/en/member", "", [name])).toBeNull(),
  );

  it("redirects anonymous member paths with a safe 307 target", () => {
    expect(
      anonymousPrivateRedirect("/en/member/settings", "?tab=a", ["other"]),
    ).toBe("/en/sign-in?next=%2Fen%2Fmember%2Fsettings%3Ftab%3Da");
    expect(anonymousPrivateRedirect("/ar/member", "", [])).toBe(
      "/ar/sign-in?next=%2Far%2Fmember",
    );
    expect(anonymousPrivateRedirect("/en/search", "", [])).toBeNull();
    expect(anonymousPrivateRedirect("/xx/member", "", [])).toBeNull();
    expect(
      anonymousPrivateRedirect(`/en/member/${"x".repeat(1100)}`, "", []),
    ).toBe("/en/sign-in");
  });
});

describe("public HTML cache header (prompt 70 P1-2)", () => {
  it("is public for anonymous GETs of allowlisted public families only", async () => {
    const { PUBLIC_HTML_CACHE_CONTROL, publicCacheControl } = await import(
      "./request-path"
    );
    for (const path of [
      "/en",
      "/ar/",
      "/en/search",
      "/en/listings/some-listing",
      "/ja/roadmaps",
      "/de/roadmaps/data-engineering-roadmap",
      "/fr/best/sql",
      "/en/legal/privacy",
      "/en/faq",
      "/en/companies/ai-policies",
    ])
      expect(publicCacheControl("GET", path, []), path).toBe(
        PUBLIC_HTML_CACHE_CONTROL,
      );
    for (const path of [
      "/en/member",
      "/en/member/saved",
      "/en/console",
      "/en/sign-in",
      "/en/notifications/unsubscribe",
      "/en/listings/a/b",
    ])
      expect(publicCacheControl("GET", path, []), path).toBeNull();
    expect(publicCacheControl("POST", "/en/search", [])).toBeNull();
    for (const cookie of [
      "better-auth.session_token",
      "__Secure-better-auth.session_token",
    ])
      expect(publicCacheControl("GET", "/en/search", [cookie])).toBeNull();
    expect(publicCacheControl("GET", "/en/search", ["NEXT_LOCALE"])).toBe(
      PUBLIC_HTML_CACHE_CONTROL,
    );
    // Prompt 70 security review: flight requests and free-text search stay
    // out of shared caches.
    expect(
      publicCacheControl("GET", "/en/roadmaps", [], { flight: true }),
    ).toBeNull();
    expect(
      publicCacheControl("GET", "/en/search", [], { query: true }),
    ).toBeNull();
    expect(
      publicCacheControl("GET", "/en/search", [], {
        flight: false,
        query: false,
      }),
    ).toBe(PUBLIC_HTML_CACHE_CONTROL);
  });
});
