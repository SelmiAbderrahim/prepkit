import { describe, expect, it } from "vitest";

import {
  SUBMISSION_STATUSES,
  SUBMISSION_TRANSITIONS,
  canTransitionSubmission,
  decodeSubmissionCursor,
  encodeSubmissionCursor,
  normalizeSubmissionUrl,
  submissionCreate,
  submissionProposal,
  submissionResubmit,
} from "./submissions";

const proposal = {
  title: "  Synthetic interview guide  ",
  description: "  Deterministic fixture content.  ",
  url: "https://EXAMPLE.invalid/guide/",
  publisherName: "  Fixture Publisher  ",
  type: "resource" as const,
  difficulty: "medium",
  priceModel: "free" as const,
  priceMinor: null,
  currency: null,
  disclosure: null,
  categories: ["system-design", "algorithms", "algorithms"],
  tags: ["arrays", "arrays"],
  roles: ["software-engineer"],
  languages: ["typescript"],
  originalContentConfirmed: true as const,
};

describe("submission state and validation contract", () => {
  it("enumerates every legal and illegal transition", () => {
    const expected = new Set([
      "draft:pending",
      "pending:approved",
      "pending:rejected",
      "pending:needs_changes",
      "needs_changes:pending",
    ]);
    for (const from of SUBMISSION_STATUSES) {
      for (const to of SUBMISSION_STATUSES) {
        expect(canTransitionSubmission(from, to)).toBe(
          expected.has(`${from}:${to}`),
        );
      }
      expect(SUBMISSION_TRANSITIONS[from]).toEqual(
        SUBMISSION_STATUSES.filter((to) => expected.has(`${from}:${to}`)),
      );
    }
  });

  it("normalizes scheme/host case, ports, paths, fragments, queries, and tracking keys", () => {
    expect(
      normalizeSubmissionUrl(
        "HTTPS://Example.COM.:443//guide///?z=2&utm_source=x&A=1&fbclid=f#part",
      ),
    ).toBe("https://example.com/guide?A=1&z=2");
    expect(normalizeSubmissionUrl("https://example.com/")).toBe(
      "https://example.com/",
    );
    expect(
      normalizeSubmissionUrl(
        "https://example.com/path?mc_cid=1&MC_EID=2&gclid=3&dclid=4&msclkid=5&ref=x&ref_src=y&keep=yes",
      ),
    ).toBe("https://example.com/path?keep=yes");
  });

  it("property-checks normalization idempotence across deterministic URL variants", () => {
    const hosts = ["EXAMPLE.com", "Sub.Example.COM."];
    const paths = ["/", "/guide/", "//guide///part//"];
    const queries = ["", "?b=2&a=1", "?utm_campaign=x&a=1", "?fbclid=x"];
    for (const host of hosts) {
      for (const path of paths) {
        for (const query of queries) {
          const once = normalizeSubmissionUrl(`https://${host}${path}${query}`);
          expect(normalizeSubmissionUrl(once)).toBe(once);
          expect(once).not.toMatch(/utm_|fbclid/i);
          expect(new URL(once).hostname).toBe(
            new URL(once).hostname.toLowerCase(),
          );
        }
      }
    }
  });

  it.each([
    "http://example.com",
    "ftp://example.com/file",
    "https://user@example.com",
    "https://user:pass@example.com",
  ])("rejects a non-public-HTTPS shape: %s", (value) => {
    expect(() => normalizeSubmissionUrl(value)).toThrow(
      "Submission URL must be public HTTPS",
    );
    expect(
      submissionProposal.safeParse({ ...proposal, url: value }).success,
    ).toBe(false);
  });

  it("validates guest email, locale, disclosure, money, deduped facets, and strict input", () => {
    const parsed = submissionCreate.parse({
      proposal,
      listingKind: "free_with_badge",
      email: " submitter@example.invalid ",
      locale: "ar",
    });
    expect(parsed.email).toBe("submitter@example.invalid");
    expect(parsed.proposal.categories).toEqual(["algorithms", "system-design"]);
    expect(parsed.proposal.tags).toEqual(["arrays"]);
    expect(
      submissionCreate.safeParse({
        proposal,
        listingKind: "paid",
        email: "not-an-email",
        locale: "en",
      }).success,
    ).toBe(false);
    expect(
      submissionCreate.safeParse({
        proposal,
        listingKind: "sponsored",
        email: "guest@example.invalid",
        locale: "en",
      }).success,
    ).toBe(false);
    expect(
      submissionCreate.safeParse({
        proposal: { ...proposal, disclosure: "Clearly sponsored." },
        listingKind: "sponsored",
        email: "guest@example.invalid",
        locale: "en",
        extra: true,
      }).success,
    ).toBe(false);
    for (const invalid of [
      { priceModel: "free", priceMinor: 1, currency: "USD" },
      { priceModel: "paid", priceMinor: 100, currency: null },
      { priceModel: "paid", priceMinor: null, currency: "USD" },
      { priceModel: "paid", priceMinor: 1.5, currency: "USD" },
      { priceModel: "paid", priceMinor: 100, currency: "usd" },
    ]) {
      expect(
        submissionProposal.safeParse({ ...proposal, ...invalid }).success,
      ).toBe(false);
    }
  });

  it("bounds the resubmit schema and round-trips only valid cursors", () => {
    expect(
      submissionResubmit.safeParse({
        statusToken: "x".repeat(32),
        proposal,
      }).success,
    ).toBe(true);
    const value = {
      createdAt: new Date("2026-09-26T08:00:00.000Z"),
      id: "24000000-0000-4000-8000-000000000002",
    };
    expect(decodeSubmissionCursor(encodeSubmissionCursor(value))).toEqual(
      value,
    );
    for (const invalid of [
      "not-base64-json",
      Buffer.from(JSON.stringify({ v: 2, ...value })).toString("base64url"),
      Buffer.from(
        JSON.stringify({ v: 1, createdAt: "bad", id: value.id }),
      ).toString("base64url"),
      Buffer.from(
        JSON.stringify({ v: 1, createdAt: value.createdAt, id: "bad" }),
      ).toString("base64url"),
    ]) {
      expect(() => decodeSubmissionCursor(invalid)).toThrow();
    }
  });
});
