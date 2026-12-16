import { describe, expect, it } from "vitest";

import { itemReportInput } from "./item-report-input";
import {
  ITEM_REPORT_DETAILS_MAX,
  ITEM_REPORT_REASONS,
  ITEM_REPORT_TARGETS,
  reportReasonsFor,
} from "./item-reports";

const valid = {
  targetType: "listing",
  targetId: "34000000-0000-4000-8000-000000000001",
  reason: "incorrect",
  details: "Synthetic correction evidence.",
  locale: "en",
  requestId: "request-3401",
} as const;

describe("item report contract", () => {
  it("keeps the four public target kinds and company-only policy reason", () => {
    expect(ITEM_REPORT_TARGETS).toEqual([
      "listing",
      "company",
      "question",
      "roadmap",
    ]);
    expect(reportReasonsFor("company")).toBe(ITEM_REPORT_REASONS);
    expect(reportReasonsFor("listing")).not.toContain("outdated_policy");
    expect(reportReasonsFor("question")).not.toContain("outdated_policy");
    expect(reportReasonsFor("roadmap")).not.toContain("outdated_policy");
  });

  it("accepts trimmed bounded input in every locale", () => {
    for (const locale of ["en", "es", "fr", "de", "ar", "ru", "zh", "ja"])
      expect(
        itemReportInput.parse({
          ...valid,
          details: "  Synthetic correction evidence.  ",
          locale,
        }).details,
      ).toBe("Synthetic correction evidence.");
  });

  it.each([
    { targetType: "article" },
    { targetId: "not-a-uuid" },
    { reason: "outdated" },
    { details: " " },
    { details: "x".repeat(ITEM_REPORT_DETAILS_MAX + 1) },
    { locale: "it" },
    { requestId: "short" },
    { requestId: "x".repeat(121) },
    { unexpected: true },
  ])("rejects malformed strict input %#", (change) => {
    expect(itemReportInput.safeParse({ ...valid, ...change }).success).toBe(
      false,
    );
  });
});

describe("report details by reason (prompt 70 P2-8)", () => {
  const base = {
    targetType: "listing" as const,
    targetId: "00000000-0000-4000-8000-000000000070",
    locale: "en" as const,
    requestId: "request-70-0001",
  };
  it("accepts a broken-link report without details and refuses others", async () => {
    const { itemReportInput } = await import("./item-report-input");
    const { reportDetailsRequired } = await import("./item-reports");
    expect(reportDetailsRequired("broken_link")).toBe(false);
    for (const reason of [
      "incorrect",
      "attribution",
      "outdated_policy",
      "other",
    ] as const)
      expect(reportDetailsRequired(reason)).toBe(true);
    expect(
      itemReportInput.safeParse({ ...base, reason: "broken_link", details: "" })
        .success,
    ).toBe(true);
    expect(
      itemReportInput.safeParse({
        ...base,
        reason: "broken_link",
        details: "  ",
      }).success,
    ).toBe(true);
    const other = itemReportInput.safeParse({
      ...base,
      reason: "other",
      details: "   ",
    });
    expect(other.success).toBe(false);
    expect(other.error?.issues[0]?.path).toEqual(["details"]);
    expect(
      itemReportInput.safeParse({
        ...base,
        reason: "broken_link",
        details: "x".repeat(1001),
      }).success,
    ).toBe(false);
  });
});
