// @vitest-environment node
import { describe, expect, it } from "vitest";

import { GET } from "./route";

describe("first-party llms-full discovery", () => {
  it("contains only PrepKit-owned landing/About copy and public policy links", async () => {
    const response = GET();
    const text = await response.text();
    expect(response.headers.get("content-type")).toContain("text/plain");
    expect(text).toContain("# PrepKit");
    expect(text).toContain("/en/legal/editorial");
    expect(text).toContain("/en/legal/ai-policy");
    expect(text).not.toMatch(
      /roadmap\.sh|neetcode|leetcode|developer-roadmap|tech-interview-handbook/i,
    );
  });
});
