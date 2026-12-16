// @vitest-environment node
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

// The Node seeder owns this JavaScript contract. Importing it here exercises
// the exact validation path used before any database write.
// @ts-expect-error The operational .mjs module intentionally has no TS build output.
import { validateCompanyPolicyRevisions } from "../../../scripts/prepkit-company-policy-contract.mjs";

const baselinePath = "data/prepkit-seed/ai-policy-register.json";
const revisionsPath = "data/prepkit-seed/company-policy-revisions.json";

const MANUAL_FETCH_METHOD = "manual-fetch-operator-reviewed";

const baseline = JSON.parse(readFileSync(baselinePath, "utf8"));
const checkedInRevisions = JSON.parse(readFileSync(revisionsPath, "utf8"));

function revision(overrides: Record<string, unknown> = {}) {
  const sourceUrl = "https://careers.example.invalid/hiring";
  return {
    id: "synthetic-policy-2026-10-05",
    company: "Synthetic Company",
    supersedes: null,
    allowsAI: "no",
    aiPolicyNotes:
      "The official guide says candidates complete this round without AI tools.",
    roundsAffected: ["Technical screen"],
    roleScope: "Software engineering candidates",
    regionScope: "Global guide",
    proctoringNotes:
      "Follow the written invitation and recruiter instructions.",
    sourceUrl,
    sourceTitle: "Synthetic hiring guide",
    sourceDate: "2026-10-01",
    sourceDateBasis: "publication",
    verifiedAt: "2026-10-05",
    evidenceStatus: "verified_primary",
    sourceType: "Official company source",
    contentHash: `sha256:${"a".repeat(64)}`,
    stalenessWindowDays: 90,
    staleAfter: "2027-01-03",
    publisher: "Synthetic Company",
    fetchedAt: "2026-10-05T08:00:00.000Z",
    acquisitionMethod: "official-api",
    usageBasis: "fact",
    accessDecision: {
      robotsUrl: "https://careers.example.invalid/robots.txt",
      robotsHash: "b".repeat(64),
      termsUrl: "https://careers.example.invalid/terms",
      termsHash: "c".repeat(64),
      checkedAt: "2026-10-04T08:00:00.000Z",
      approvedSourceUrl: sourceUrl,
      decision: "facts-only",
      loginRequired: false,
    },
    processStages: [
      {
        name: "Technical screen",
        format: "Video call with a shared editor",
        durationMinutes: 60,
        notes: "PrepKit advice: practise explaining each decision aloud.",
        sourceUrl,
        sourcePublishedAt: "2026-10-01",
      },
    ],
    humanReview: {
      required: true,
      approvedBy: "synthetic-reviewer",
      approvedAt: "2026-10-05T09:00:00.000Z",
    },
    ...overrides,
  };
}

function fetchEvidence(overrides: Record<string, unknown> = {}) {
  const base = revision();
  return {
    fetchedUrl: base.sourceUrl,
    finalUrl: base.sourceUrl,
    fetchDate: "2026-10-05",
    fetchTools: "Synthetic manual page read",
    fetchedTextSha256: base.contentHash,
    fetchedTextHashBasis: "sha256 of the UTF-8 policy passage on the page",
    excerpt: "Candidates complete this round without AI tools.",
    robotsHashNullReason: "robots.txt was read; the reader kept no bytes.",
    termsHashNullReason: "Terms were read; the reader kept no bytes to hash.",
    approvalBasis: "Synthetic operator approval recorded for this test row.",
    ...overrides,
  };
}

function manualRevision(overrides: Record<string, unknown> = {}) {
  const base = revision();
  return revision({
    acquisitionMethod: MANUAL_FETCH_METHOD,
    accessDecision: {
      ...base.accessDecision,
      robotsHash: null,
      termsHash: null,
    },
    manualFetch: fetchEvidence(),
    ...overrides,
  });
}

function validate(rows: unknown[]) {
  return validateCompanyPolicyRevisions(
    baseline,
    { version: 1, rows },
    new Date("2026-10-05T12:00:00.000Z"),
  );
}

describe("prompt 08 company evidence contract", () => {
  it("allows reviewed process facts with unknown AI status but keeps policy upgrades human-gated", () => {
    const row = revision({
      allowsAI: "unknown",
      evidenceStatus: "unverified",
      stalenessWindowDays: 0,
      staleAfter: "2026-10-05",
      humanReview: { required: true, approvedBy: null, approvedAt: null },
      processReview: {
        decision: "OD-3X-03",
        reviewedBy: "PrepKit acquisition agent",
        reviewedAt: "2026-10-05T10:00:00.000Z",
        evidenceArtifact: "data/prepkit-seed/company-acquisition-resume.json",
      },
    });
    expect(validate([row]).rows).toHaveLength(1);
    expect(() =>
      validate([{ ...row, evidenceStatus: "verified_primary" }]),
    ).toThrow(/human review/);
    expect(() => validate([{ ...row, allowsAI: "yes" }])).toThrow(
      /human review/,
    );
    expect(() => validate([{ ...row, processReview: undefined }])).toThrow(
      /human review/,
    );
  });
  it("preserves the original 19 companies and 23 policy rows byte for byte", () => {
    const digest = createHash("sha256")
      .update(readFileSync(baselinePath))
      .digest("hex");
    expect(baseline).toHaveLength(23);
    expect(
      new Set(baseline.map((row: { company: string }) => row.company)).size,
    ).toBe(19);
    expect(digest).toBe(
      "11fc51458e52524be41fd35f1c19879bc24e823784c81a103a1445fd76c2d04b",
    );
    expect(checkedInRevisions).toMatchObject({
      version: 1,
      baselineRegister: baselinePath,
      policy:
        "Append reviewed observations with unique row IDs. Preserve the 23 historical rows. Unknown policy is immediately stale. Human review is required before any source-quality upgrade. An operator-reviewed manual fetch must cite the company's own source and record the fetched and final URL, fetch date, text hash and a quoted excerpt of 40 words or fewer.",
      rows: expect.any(Array),
    });
  });

  it("requires source, fetch, acquisition, hash, usage, access and stage evidence", () => {
    expect(validate([revision()]).rows).toHaveLength(1);
    for (const field of [
      "sourceUrl",
      "publisher",
      "fetchedAt",
      "acquisitionMethod",
      "contentHash",
      "usageBasis",
      "accessDecision",
      "processStages",
    ]) {
      const row = revision();
      delete (row as Record<string, unknown>)[field];
      expect(() => validate([row]), field).toThrow();
    }
  });

  it.each([
    "https://glassdoor.com/Interview/example",
    "https://jobs.linkedin.com/example",
    "https://teamblind.com/post/example",
    "https://blind.com/post/example",
  ])("rejects excluded evidence domain %s", (sourceUrl) => {
    const row = revision({ sourceUrl });
    expect(() => validate([row])).toThrow(/allowed source/);
  });

  it("rejects login-gated and stale or mismatched acquisition clearance", () => {
    const login = revision();
    (login.accessDecision as { loginRequired: boolean }).loginRequired = true;
    expect(() => validate([login])).toThrow();

    const stale = revision();
    stale.accessDecision.checkedAt = "2026-08-01T08:00:00.000Z";
    expect(() => validate([stale])).toThrow(
      "Missing current path-specific acquisition clearance",
    );

    const mismatch = revision();
    mismatch.accessDecision.approvedSourceUrl =
      "https://careers.example.invalid/other";
    expect(() => validate([mismatch])).toThrow(
      "Missing current path-specific acquisition clearance",
    );
  });

  it("enforces unknown-immediately-stale and the exact 90-day refresh window", () => {
    expect(
      validate([
        revision({
          allowsAI: "unknown",
          evidenceStatus: "unverified",
          stalenessWindowDays: 0,
          staleAfter: "2026-10-05",
        }),
      ]).rows[0],
    ).toMatchObject({
      allowsAI: "unknown",
      evidenceStatus: "unverified",
      stalenessWindowDays: 0,
    });
    expect(() =>
      validate([
        revision({ stalenessWindowDays: 0, staleAfter: "2026-10-05" }),
      ]),
    ).toThrow("Invalid policy refresh window");
    expect(() =>
      validate([
        revision({
          allowsAI: "yes",
          evidenceStatus: "unverified",
          stalenessWindowDays: 0,
          staleAfter: "2026-10-05",
        }),
      ]),
    ).toThrow("Unverified expansion policy must remain unknown");
  });

  it("does not allow a source-quality upgrade without the human-review flag", () => {
    const unreviewed = revision({
      humanReview: { required: true, approvedBy: null, approvedAt: null },
    });
    expect(() => validate([unreviewed])).toThrow(
      "Publication and source-quality upgrades require human review",
    );
  });

  it("accepts an approved manual fetch of the company's own page with stated clearance gaps", () => {
    expect(validate([manualRevision()]).rows).toHaveLength(1);
    expect(
      validate([
        manualRevision({
          accessDecision: revision().accessDecision,
          manualFetch: fetchEvidence({
            robotsHashNullReason: null,
            termsHashNullReason: null,
          }),
        }),
      ]).rows,
    ).toHaveLength(1);
    expect(
      validate([
        manualRevision({
          manualFetch: fetchEvidence({
            fetchedUrl: "https://careers.example.invalid/old-hiring",
            excerpt: Array.from({ length: 40 }, () => "word").join(" "),
          }),
        }),
      ]).rows,
    ).toHaveLength(1);
  });

  it("requires a named human approver for every manual fetch", () => {
    expect(() =>
      validate([
        manualRevision({
          humanReview: { required: true, approvedBy: null, approvedAt: null },
        }),
      ]),
    ).toThrow(/named human approver/);
    expect(() =>
      validate([
        manualRevision({
          allowsAI: "unknown",
          evidenceStatus: "unverified",
          stalenessWindowDays: 0,
          staleAfter: "2026-10-05",
          humanReview: { required: true, approvedBy: null, approvedAt: null },
          processReview: {
            decision: "OD-3X-03",
            reviewedBy: "PrepKit acquisition agent",
            reviewedAt: "2026-10-05T10:00:00.000Z",
            evidenceArtifact:
              "data/prepkit-seed/company-acquisition-resume.json",
          },
        }),
      ]),
    ).toThrow(/named human approver/);
    expect(() =>
      validate([
        manualRevision({
          humanReview: {
            required: true,
            approvedBy: "operator",
            approvedAt: "2026-10-06T00:00:00.000Z",
          },
        }),
      ]),
    ).toThrow(/named human approver/);
    expect(() =>
      validate([manualRevision({ manualFetch: undefined })]),
    ).toThrow(/recorded fetch evidence/);
  });

  it("rejects secondary sources and cross-host redirects for manual fetches", () => {
    expect(() =>
      validate([manualRevision({ publisher: "Interview Blog" })]),
    ).toThrow(/own official source/);
    expect(() =>
      validate([manualRevision({ evidenceStatus: "verified_corroborated" })]),
    ).toThrow(/own official source/);
    expect(() =>
      validate([manualRevision({ sourceType: "Dated secondary report" })]),
    ).toThrow();
    expect(() =>
      validate([
        manualRevision({
          manualFetch: fetchEvidence({
            fetchedUrl: "https://blog.example.org/company-hiring",
          }),
        }),
      ]),
    ).toThrow(/cited source on the fetched host/);
    expect(() =>
      validate([
        manualRevision({
          manualFetch: fetchEvidence({
            finalUrl: "https://careers.example.invalid/other",
          }),
        }),
      ]),
    ).toThrow(/cited source on the fetched host/);
  });

  it("binds manual fetch evidence to the row's date, hash and excerpt limit", () => {
    expect(() =>
      validate([
        manualRevision({
          manualFetch: fetchEvidence({
            excerpt: Array.from({ length: 41 }, () => "word").join(" "),
          }),
        }),
      ]),
    ).toThrow(/40 words or fewer/);
    expect(() =>
      validate([
        manualRevision({
          manualFetch: fetchEvidence({ fetchDate: "2026-10-04" }),
        }),
      ]),
    ).toThrow(/fetchedAt and verifiedAt/);
    expect(() =>
      validate([
        manualRevision({
          manualFetch: fetchEvidence({
            fetchedTextSha256: `sha256:${"e".repeat(64)}`,
          }),
        }),
      ]),
    ).toThrow(/content hash/);
    expect(() =>
      validate([
        manualRevision({
          manualFetch: fetchEvidence({ robotsHashNullReason: null }),
        }),
      ]),
    ).toThrow(/stated reason/);
    expect(() =>
      validate([manualRevision({ accessDecision: revision().accessDecision })]),
    ).toThrow(/stated reason/);
  });

  it("keeps clearance hashes mandatory for every other acquisition method", () => {
    for (const acquisitionMethod of ["official-api", "firecrawl-scrape"]) {
      for (const accessDecision of [
        { ...revision().accessDecision, robotsHash: null },
        { ...revision().accessDecision, termsHash: null },
      ])
        expect(() =>
          validate([revision({ acquisitionMethod, accessDecision })]),
        ).toThrow(/Only an operator-reviewed manual fetch/);
      expect(() =>
        validate([
          revision({ acquisitionMethod, manualFetch: fetchEvidence() }),
        ]),
      ).toThrow(/Only an operator-reviewed manual fetch/);
    }
  });

  it("requires scoped, dated citations for every process stage", () => {
    for (const processStages of [
      [
        {
          ...revision().processStages[0],
          sourceUrl: "https://careers.example.invalid/other",
        },
      ],
      [
        {
          ...revision().processStages[0],
          sourcePublishedAt: "2026-09-30",
        },
      ],
      [{ ...revision().processStages[0], name: "Unscoped round" }],
    ]) {
      expect(() => validate([revision({ processStages })])).toThrow(
        "Each process stage needs its own scoped citation",
      );
    }
  });

  it("accepts one same-company supersession and rejects overwrite chains", () => {
    const prior = baseline[0] as { id: string; company: string };
    const first = revision({ company: prior.company, supersedes: prior.id });
    expect(validate([first]).superseded).toEqual(new Set([prior.id]));
    expect(() =>
      validate([
        first,
        revision({
          id: "second-synthetic-revision",
          company: prior.company,
          supersedes: prior.id,
        }),
      ]),
    ).toThrow("Revision must supersede one known observation");
    expect(() =>
      validate([revision({ company: "Other Company", supersedes: prior.id })]),
    ).toThrow("Revision must supersede one known observation");
  });

  it("validates every checked-in revision", () => {
    // One Canonical expansion row, seven 2026-12-10 operator refreshes and
    // nine prompt 65 agent-reviewed FDE posting rows (unknown, unverified).
    expect(checkedInRevisions.rows).toHaveLength(17);
    expect(
      validateCompanyPolicyRevisions(
        baseline,
        checkedInRevisions,
        new Date("2026-12-11T12:00:00Z"),
      ).rows,
    ).toHaveLength(17);
  });

  it("records the 2026-12-10 operator refreshes as dated official-source supersessions", () => {
    const refreshed = checkedInRevisions.rows.filter(
      (row: { acquisitionMethod: string }) =>
        row.acquisitionMethod === MANUAL_FETCH_METHOD,
    );
    const { superseded } = validateCompanyPolicyRevisions(
      baseline,
      checkedInRevisions,
      new Date("2026-12-11T12:00:00Z"),
    );
    const supersedes: string[] = refreshed.map(
      (row: { supersedes: string }) => row.supersedes,
    );
    expect([...supersedes].sort()).toEqual([
      "anthropic-performance-take-home",
      "canva-ai-assisted-technical",
      "datadog-ai-coding",
      "datadog-other-live-interviews",
      "microsoft-assessments-interviews",
      "redhat-business-panel",
      "redhat-technical-conditional",
    ]);
    expect(superseded).toEqual(new Set(supersedes));
    for (const row of refreshed)
      expect(row).toMatchObject({
        verifiedAt: "2026-12-10",
        staleAfter: "2027-03-10",
        stalenessWindowDays: 90,
        evidenceStatus: "verified_primary",
        humanReview: { required: true, approvedBy: "PrepKit operator" },
        manualFetch: { fetchDate: "2026-12-10" },
      });
    // Rows the operator did not approve keep their historical observation.
    for (const id of [
      "google-code-comprehension",
      "amazon-live-interviews",
      "meta-ai-enabled-coding",
      "meta-ai-free-coding",
      "shopify-technical-interview",
      "rippling-technical-coding",
      "coinbase-repository-coding",
      "coinbase-system-design",
    ])
      expect(superseded.has(id), id).toBe(false);
  });
});
