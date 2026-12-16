import { describe, expect, it } from "vitest";

import { locales } from "@/lib/seo/site";

import {
  findingsText,
  pairFindings,
  rangeOverlap,
  scenario,
  scenarioFindings,
  verifiedRoundDimensions,
} from "./scenarios";

const all = <T>(value: T) =>
  Object.fromEntries(locales.map((locale) => [locale, value])) as Record<
    string,
    T
  >;
const CODE = [
  "export function lastPage(total: number, size: number) {",
  "  return Math.floor(total / size);",
  "}",
].join("\n");
const base = {
  slug: "ts-last-page",
  mode: "review" as const,
  language: "typescript" as const,
  difficulty: "easy" as const,
  starter: true,
  copies: all({
    title: "Last page number",
    brief: "Return the last page number.",
  }),
  code: CODE,
  defects: [
    {
      id: "d1",
      lines: [2, 2] as [number, number],
      type: "edge_case" as const,
      severity: "medium" as const,
      why: all("A partial last page is lost."),
      fixes: all(["Use Math.ceil."]),
    },
  ],
  verificationPlan: all(["Test 21 items at 10 per page.", "Test zero items."]),
  license: "prepkit-original" as const,
  status: "draft" as const,
  reviewedAt: "2026-12-13T00:00:00.000Z",
  verification: "machine-verified" as const,
};

describe("scenario contract (prompt 67 R.1)", () => {
  it("accepts a complete review scenario", () => {
    expect(scenario.safeParse(base).success).toBe(true);
  });
  it("refuses missing locales, out-of-range lines and mode mismatches", () => {
    const bad = [
      { ...base, copies: { en: base.copies.en } },
      { ...base, defects: [{ ...base.defects[0], lines: [2, 9] }] },
      { ...base, mode: "direct_verify" },
      {
        ...base,
        script: [
          {
            phase: "fix",
            goal: all("Fix it."),
            flaws: [{ type: "edge_case", instruction: "Plant an off-by-one." }],
          },
        ],
      },
      { ...base, language: "python", verification: "machine-verified" },
      { ...base, defects: [base.defects[0], base.defects[0]] },
    ];
    for (const value of bad)
      expect(scenario.safeParse(value).success).toBe(false);
  });
});

describe("findings pairing (prompt 67 R.6)", () => {
  it("measures inclusive overlap", () => {
    expect(rangeOverlap([2, 4], [4, 6])).toBe(1);
    expect(rangeOverlap([1, 2], [3, 4])).toBe(0);
  });
  it("pairs by most overlap, each finding and defect once, deterministically", () => {
    const defects = [
      { id: "d1", lines: [10, 12] as [number, number] },
      { id: "d2", lines: [20, 20] as [number, number] },
      { id: "d3", lines: [30, 31] as [number, number] },
    ];
    const findings = [
      { id: "f1", lines: [11, 11] as [number, number] },
      { id: "f2", lines: [9, 13] as [number, number] },
      { id: "f3", lines: [20, 22] as [number, number] },
      { id: "f4", lines: [50, 51] as [number, number] },
    ];
    const result = pairFindings(findings, defects);
    expect(result.pairs).toEqual([
      { defectId: "d1", findingId: "f2" },
      { defectId: "d2", findingId: "f3" },
    ]);
    expect(result.missed).toEqual(["d3"]);
    expect(result.falseAlarms).toEqual(["f1", "f4"]);
    expect(pairFindings([...findings].reverse(), defects).pairs).toEqual(
      result.pairs,
    );
  });
});

describe("round grading checks (prompt 67 R.6, R.8)", () => {
  const findings = scenarioFindings.parse({
    findings: [
      {
        id: "f1",
        lines: [2, 2],
        what: "Floor drops the last page.",
        why: "21 items show 2 pages.",
        fix: "Use Math.ceil.",
      },
    ],
    plan: "Test lastPage(21, 10) is 3.",
  });
  const text = findingsText(findings);
  it("keeps only scores quoted from the member's own text", () => {
    const assessed = (quote: string) => ({
      status: "assessed" as const,
      score: 3,
      evidence: [quote],
      tips: ["Name the test."],
    });
    const result = verifiedRoundDimensions(
      {
        problem_framing: assessed("Floor drops the last page."),
        direction_quality: {
          status: "not_assessed",
          score: null,
          evidence: [],
          tips: [],
        },
        verification: assessed("Test lastPage(21, 10) is 3."),
        code_judgment: assessed("an invented quote"),
        round_communication: assessed("21 items show 2 pages."),
      },
      text,
    );
    expect(result.problem_framing.status).toBe("assessed");
    expect(result.verification.status).toBe("assessed");
    expect(result.code_judgment).toEqual({
      status: "not_assessed",
      score: null,
      evidence: [],
      tips: ["Name the test."],
    });
  });
  it("fits findings and plan into one practice message", () => {
    const long = "x".repeat(400);
    const big = scenarioFindings.parse({
      findings: Array.from({ length: 8 }, (_, i) => ({
        id: `f${i + 1}`,
        lines: [1, 1],
        what: long,
        why: long,
        fix: long,
      })),
      plan: "p".repeat(2000),
    });
    expect(findingsText(big).length).toBeLessThanOrEqual(12_000);
    expect(
      scenarioFindings.safeParse({
        ...big,
        findings: [...big.findings, big.findings[0]],
      }).success,
    ).toBe(false);
  });
});
