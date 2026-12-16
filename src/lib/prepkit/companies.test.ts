import { describe, expect, it } from "vitest";

import {
  ALLOWS_AI_VALUES,
  COMPANY_STATUSES,
  DEFAULT_POLICY_STALE_DAYS,
  POLICY_DISCLOSURE_KEY,
  QUESTION_LISTS,
  QUESTION_STATUSES,
  VERIFICATION_STATUSES,
  companyData,
  editorialMutation,
  interviewRound,
  isPolicyStale,
  logoReference,
  questionData,
  salaryEntry,
} from "./companies";

const USER_ID = "16000000-0000-4000-8000-000000000001";

function company(overrides: Record<string, unknown> = {}) {
  return {
    slug: "synthetic-company",
    name: "Synthetic Company",
    logo: null,
    interviewProcess: [
      {
        name: "Technical screen",
        format: "Video call",
        durationMinutes: 60,
        allowsAI: "some_rounds",
        notes: "Ask the recruiter before using any tool.",
      },
      {
        name: "Onsite",
        format: "Pairing exercise",
        durationMinutes: null,
        allowsAI: "no",
        notes: "No tools in this round.",
      },
    ],
    allowsAI: "some_rounds",
    aiPolicyNotes: "The rule varies by round.",
    sourceUrl: "https://example.invalid/policy",
    sourcePublishedAt: "2026-06-01",
    verifiedAt: "2026-06-02",
    verifiedBy: USER_ID,
    verificationStatus: "verified",
    policyStaleDays: DEFAULT_POLICY_STALE_DAYS,
    salaries: [],
    status: "approved",
    ...overrides,
  };
}

function question(overrides: Record<string, unknown> = {}) {
  return {
    slug: "two-sum-synthetic",
    title: "Synthetic two sum",
    body: "A synthetic original question body.",
    topicId: "arrays",
    patternId: "two-pointers",
    difficulty: "easy",
    externalUrl: "https://example.invalid/problems/two-sum",
    source: "Synthetic fixture",
    license: "mit",
    sourceRepo: "tech-interview-handbook",
    sourceCommit: "a".repeat(40),
    lastSynced: "2026-09-25T12:00:00.000Z",
    attribution: {
      sourceUrl: "https://example.invalid/source/two-sum",
      party: "Synthetic Publisher",
      notice: "Synthetic fixture only.",
      licenseSnapshotHash: null,
      acquisitionMethod: "manual",
      contentHash: null,
      modificationNote: "Created for deterministic testing.",
      section: "directory",
    },
    listMemberships: ["grind_75", "blind_75", "blind_75"],
    status: "approved",
    ...overrides,
  };
}

describe("company and AI-policy contracts", () => {
  it("locks every enum value and disclosure key", () => {
    expect(ALLOWS_AI_VALUES).toEqual(["yes", "some_rounds", "no", "unknown"]);
    expect(VERIFICATION_STATUSES).toEqual([
      "verified",
      "secondhand",
      "unverified",
    ]);
    expect(COMPANY_STATUSES).toEqual(["pending", "approved", "retired"]);
    expect(QUESTION_STATUSES).toEqual(["pending", "approved", "retired"]);
    expect(QUESTION_LISTS).toEqual(["blind_75", "grind_75", "neetcode_150"]);
    expect(POLICY_DISCLOSURE_KEY).toBe(
      "prepkit.companies.policy.confirmWithRecruiter",
    );
  });

  it.each(ALLOWS_AI_VALUES)("accepts allowsAI=%s", (allowsAI) => {
    const verificationStatus = allowsAI === "yes" ? "verified" : "unverified";
    expect(
      companyData.parse(company({ allowsAI, verificationStatus })).allowsAI,
    ).toBe(allowsAI);
  });

  it.each(VERIFICATION_STATUSES)(
    "accepts verification=%s",
    (verificationStatus) => {
      expect(
        companyData.parse(company({ verificationStatus, allowsAI: "unknown" }))
          .verificationStatus,
      ).toBe(verificationStatus);
    },
  );

  it("rejects an unsourced positive policy and reports Zod paths", () => {
    const result = companyData.safeParse(
      company({ verificationStatus: "unverified", allowsAI: "yes" }),
    );
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toBe(
      "Unverified policy cannot allow AI",
    );
  });

  it("preserves typed round ordering and validates round bounds", () => {
    const parsed = companyData.parse(company());
    expect(parsed.interviewProcess.map((round) => round.name)).toEqual([
      "Technical screen",
      "Onsite",
    ]);
    expect(
      interviewRound.safeParse({ ...parsed.interviewProcess[0], extra: true })
        .success,
    ).toBe(false);
    expect(
      interviewRound.safeParse({
        ...parsed.interviewProcess[0],
        durationMinutes: 0,
      }).success,
    ).toBe(false);
  });

  it("keeps per-stage citations optional and rejects a date without its URL", () => {
    const cited = company({
      interviewProcess: [
        {
          ...company().interviewProcess[0],
          sourceUrl: "https://example.invalid/stage-source",
          sourcePublishedAt: "2026-06-01",
        },
        {
          ...company().interviewProcess[1],
          sourceUrl: null,
          sourcePublishedAt: null,
        },
      ],
    });
    expect(companyData.parse(cited).interviewProcess).toMatchObject([
      { sourceUrl: "https://example.invalid/stage-source" },
      { sourceUrl: null, sourcePublishedAt: null },
    ]);
    const invalid = company({
      interviewProcess: [
        {
          ...company().interviewProcess[0],
          sourcePublishedAt: "2026-06-01",
        },
      ],
    });
    expect(companyData.safeParse(invalid).error?.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ path: ["interviewProcess", 0, "sourceUrl"] }),
      ]),
    );
  });

  it("requires salary source/date and integer ordered minor units", () => {
    const valid = {
      role: "Engineer",
      region: "Remote",
      currency: "USD",
      minMinor: 100_00,
      maxMinor: 200_00,
      sourceUrl: "https://example.invalid/salary",
      sourcePublishedAt: "2026-09-01",
    };
    expect(salaryEntry.parse(valid)).toEqual(valid);
    for (const broken of [
      { ...valid, sourceUrl: undefined },
      { ...valid, sourcePublishedAt: undefined },
      { ...valid, currency: "usd" },
      { ...valid, minMinor: 1.5 },
      { ...valid, minMinor: 300_00 },
    ]) {
      expect(salaryEntry.safeParse(broken).success).toBe(false);
    }
  });

  it("rejects credential-bearing/non-http logo URLs and empty license notes", () => {
    expect(
      logoReference.safeParse({
        url: "https://user:pass@example.invalid/logo.svg",
        licenseNote: "Licensed",
      }).success,
    ).toBe(false);
    expect(
      logoReference.safeParse({
        url: "ftp://example.invalid/logo.svg",
        licenseNote: "Licensed",
      }).success,
    ).toBe(false);
    expect(
      logoReference.safeParse({
        url: "https://example.invalid/logo.svg",
        licenseNote: " ",
      }).success,
    ).toBe(false);
  });

  it("marks policy stale before, exactly at, and after the configured boundary", () => {
    const verified = "2026-06-01T00:00:00.000Z";
    expect(
      isPolicyStale(verified, 90, new Date("2026-08-29T23:59:59.999Z")),
    ).toBe(false);
    expect(
      isPolicyStale(verified, 90, new Date("2026-08-30T00:00:00.000Z")),
    ).toBe(true);
    expect(
      isPolicyStale(verified, 90, new Date("2026-08-30T00:00:00.001Z")),
    ).toBe(true);
    expect(
      isPolicyStale("not-a-date", 90, new Date("2026-08-30T00:00:00.000Z")),
    ).toBe(true);
  });

  it("uses the current clock only when one is not supplied", () => {
    const future = new Date(Date.now() + 86_400_000).toISOString();
    expect(isPolicyStale(future, 1)).toBe(false);
  });
});

describe("question and mutation contracts", () => {
  it("normalizes unique sorted list membership and enforces slug/status", () => {
    expect(questionData.parse(question()).listMemberships).toEqual([
      "blind_75",
      "grind_75",
    ]);
    expect(
      questionData.safeParse(question({ slug: "Not Valid" })).success,
    ).toBe(false);
    expect(
      questionData.safeParse(question({ listMemberships: ["unknown"] }))
        .success,
    ).toBe(false);
    expect(
      questionData.safeParse(question({ status: "deleted" })).success,
    ).toBe(false);
  });

  it("enforces NeetCode link-only fields and original-problem links", () => {
    expect(
      questionData.safeParse(
        question({ sourceRepo: "neetcode-io", body: "copied" }),
      ).error?.issues,
    ).toEqual(
      expect.arrayContaining([expect.objectContaining({ path: ["body"] })]),
    );
    expect(
      questionData.safeParse(
        question({
          sourceRepo: "neetcode-io",
          body: null,
          externalUrl: "https://neetcode.io/problems/two-sum",
        }),
      ).error?.issues,
    ).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ path: ["externalUrl"] }),
      ]),
    );
    expect(
      questionData.parse(
        question({
          sourceRepo: "neetcode-io",
          body: null,
          sourceCommit: null,
          lastSynced: null,
        }),
      ).body,
    ).toBeNull();
  });

  it("rejects malformed provenance and accepts a strict valid record", () => {
    expect(questionData.parse(question()).title).toBe("Synthetic two sum");
    expect(
      questionData.safeParse(question({ sourceCommit: "short" })).success,
    ).toBe(false);
    expect(
      questionData.safeParse(question({ externalUrl: "javascript:alert(1)" }))
        .success,
    ).toBe(false);
    expect(
      questionData.safeParse({ ...question(), unexpected: true }).success,
    ).toBe(false);
  });

  it("requires bounded idempotency keys and reasons", () => {
    expect(
      editorialMutation.parse({
        idempotencyKey: "abcdefgh",
        reason: "valid reason",
      }),
    ).toEqual({ idempotencyKey: "abcdefgh", reason: "valid reason" });
    expect(
      editorialMutation.safeParse({ idempotencyKey: "short", reason: "ok" })
        .success,
    ).toBe(false);
  });
});

describe("policy freshness window (prompt 70 P3-10)", () => {
  // The register (03-ai-interview-policy-register.md) sets the public
  // window per row: 90 days by default, 30 for a monthly commercial list.
  // The prompt's 60-day figure is not used; the register wins.
  const checked = new Date("2026-01-01T00:00:00.000Z");
  const day = 86_400_000;
  it.each([
    [90, 89, false],
    [90, 90, true],
    [90, 91, true],
    [30, 29, false],
    [30, 30, true],
    [30, 31, true],
  ] as const)(
    "a %i-day window: %i days after the check -> stale %s",
    async (window, elapsed, stale) => {
      const { isPolicyStale } = await import("./companies");
      expect(
        isPolicyStale(
          checked,
          window,
          new Date(checked.getTime() + elapsed * day),
        ),
      ).toBe(stale);
    },
  );

  it("defaults to the register's 90 days and treats an invalid date as stale", async () => {
    const { DEFAULT_POLICY_STALE_DAYS, isPolicyStale } = await import(
      "./companies"
    );
    expect(DEFAULT_POLICY_STALE_DAYS).toBe(90);
    expect(isPolicyStale("not a date", 90)).toBe(true);
  });
});
