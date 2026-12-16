// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { locales } from "@/lib/seo/site";

import { renderFirstReport } from "./first-report";

describe("first-report email (prompt 67 M.5)", () => {
  it("renders in every locale with the skill, the score and fixed links only", () => {
    for (const locale of locales) {
      const mail = renderFirstReport({
        locale,
        dimension: "tradeoffs",
        score: 2,
        drillUrl: `https://example.invalid/${locale}/member/drills/next?skill=tradeoffs`,
        settingsUrl: `https://example.invalid/${locale}/member/settings`,
        unsubscribeUrl: "https://example.invalid/unsubscribe?token=t",
      });
      expect(mail.subject.length).toBeGreaterThan(0);
      expect(mail.text).toContain("/member/drills/next?skill=tradeoffs");
      expect(mail.text).toContain("2");
      // No tracking pixel or extra link identifiers.
      expect(mail.html).not.toMatch(/<img/i);
      expect(mail.html.match(/href="/g)?.length).toBe(3);
    }
  });
});
