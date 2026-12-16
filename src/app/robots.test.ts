import { describe, expect, it } from "vitest";

import robots from "./robots";

describe("PrepKit crawler policy", () => {
  it("allows each named AI crawler while excluding every private surface", () => {
    const result = robots();
    const rule = Array.isArray(result.rules) ? result.rules[0] : result.rules;
    expect(rule?.userAgent).toEqual([
      "*",
      "GPTBot",
      "OAI-SearchBot",
      "ClaudeBot",
      "PerplexityBot",
      "Google-Extended",
    ]);
    expect(rule?.allow).toBe("/");
    expect(rule?.disallow).toEqual(
      expect.arrayContaining([
        "/api/",
        "/*?*cursor=",
        "/*?*sort=",
        "/*?*category=",
        "/*?*type=",
        "/*?*topic=",
        "/*?*role=",
        "/*?*company=",
        "/*?*difficulty=",
        "/*?*price=",
        "/*?*language=",
        "/*?*kind=",
        // Prompt 61 P2.3: question index mode filter and page number.
        "/*?*mode=",
        "/*?*page=",
        "/*/member",
        "/*/sign-in",
        "/*/sign-out",
        "/*/session-expired",
      ]),
    );
    expect(result.sitemap).toEqual(["http://localhost:3000/sitemap.xml"]);
    expect(result.host).toBe("http://localhost:3000");
    expect(rule?.disallow).not.toEqual(
      expect.arrayContaining(["/_next/", "/brand/", "/*.css", "/*.js"]),
    );
  });
});
