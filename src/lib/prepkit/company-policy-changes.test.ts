// @vitest-environment node
import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import {
  type RegisterRow,
  detectPolicyChanges,
  policyChangeKey,
  registerHistory,
  registerPolicy,
} from "../../../scripts/prepkit-company-policy-changes.mjs";
// @ts-expect-error The operational .mjs contract intentionally has no types.
import { validateCompanyPolicyRevisions } from "../../../scripts/prepkit-company-policy-contract.mjs";

const COMPANY = "67000000-0000-4000-8000-00000000c001";
const before = {
  allowsAI: "some_rounds",
  verificationStatus: "verified",
  policySourceUrl: "https://example.com/careers/ai",
  sourcePublishedAt: "2026-06-01",
};

describe("company policy change detection (prompt 67 C.2)", () => {
  it("names each changed field with its old and new value", () => {
    const changes = detectPolicyChanges(
      before,
      {
        ...before,
        allowsAI: "no",
        sourcePublishedAt: new Date("2026-12-10T00:00:00Z"),
      },
      COMPANY,
    );
    expect(changes.map((change) => change.field)).toEqual([
      "allowsAI",
      "sourcePublishedAt",
    ]);
    expect(changes[0]).toMatchObject({
      companyId: COMPANY,
      changeType: "ai_policy",
      oldValue: "some_rounds",
      newValue: "no",
      sourceUrl: "https://example.com/careers/ai",
      sourceDate: "2026-12-10",
    });
    expect(changes[0]?.idempotencyKey).toMatch(/^[a-f0-9]{64}$/);
  });

  it("finds nothing for an unchanged record, a new company or whitespace", () => {
    expect(detectPolicyChanges(before, { ...before }, COMPANY)).toEqual([]);
    expect(detectPolicyChanges(null, before, COMPANY)).toEqual([]);
    expect(
      detectPolicyChanges(
        before,
        { ...before, policySourceUrl: ` ${before.policySourceUrl} ` },
        COMPANY,
      ),
    ).toEqual([]);
  });

  it("gives the same edit the same key whichever path found it", () => {
    // The admin path passes Date objects; the seed passes register strings.
    const admin = detectPolicyChanges(
      { ...before, sourcePublishedAt: new Date("2026-06-01T00:00:00Z") },
      { ...before, allowsAI: "no", sourcePublishedAt: new Date("2026-06-01") },
      COMPANY,
    );
    const seed = detectPolicyChanges(
      before,
      { ...before, allowsAI: "no" },
      COMPANY,
    );
    expect(admin).toEqual(seed);
    const { idempotencyKey, ...rest } = seed[0]!;
    expect(policyChangeKey(rest)).toBe(idempotencyKey);
  });
});

describe("register history (prompt 67 C.3)", () => {
  const register = JSON.parse(
    readFileSync("data/prepkit-seed/ai-policy-register.json", "utf8"),
  ) as RegisterRow[];
  const revisions = JSON.parse(
    readFileSync("data/prepkit-seed/company-policy-revisions.json", "utf8"),
  );
  const validated = validateCompanyPolicyRevisions(register, revisions) as {
    rows: RegisterRow[];
  };
  const ids = new Map(
    [
      ...new Set([...register, ...validated.rows].map((row) => row.company)),
    ].map((name, index) => [
      name,
      `67000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
    ]),
  );

  it("derives the company policy the seed writes", () => {
    const microsoft = register.filter((row) => row.company === "Microsoft");
    expect(registerPolicy(microsoft)).toEqual(
      expect.objectContaining({
        allowsAI: expect.any(String),
        verificationStatus: expect.any(String),
      }),
    );
  });

  it("replays reviewed revisions into dated field changes, deterministically", () => {
    const history = registerHistory(register, validated.rows, ids);
    expect(history).toEqual(registerHistory(register, validated.rows, ids));
    expect(history.length).toBeGreaterThan(0);
    for (const change of history) {
      expect(change.oldValue).not.toBe(change.newValue);
      expect(change.recordedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(change.sourceDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
    // Companies first seen in a revision (job postings) are not changes.
    const palantir = ids.get("Palantir");
    expect(history.some((change) => change.companyId === palantir)).toBe(false);
    // Keys are unique: replaying the history inserts each entry once.
    expect(new Set(history.map((change) => change.idempotencyKey)).size).toBe(
      history.length,
    );
  });
});
