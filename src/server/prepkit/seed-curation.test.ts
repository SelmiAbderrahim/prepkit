/** @vitest-environment node */
import { describe, expect, it } from "vitest";

import { seedCoverage } from "../../../scripts/prepkit-seed/coverage";
import { companyFromFacts } from "../../../scripts/prepkit-seed/policy";
import {
  canonicalUrl,
  digest,
} from "../../../scripts/prepkit-seed/seed-evidence";
import {
  candidate,
  originalDescription,
  score,
  stage,
} from "../../../scripts/prepkit-seed/staging";
import { listingData } from "../../lib/prepkit/listings";

const now = new Date("2026-09-26T12:00:00.000Z");
const baseFields = {
  title: "Synthetic Interview Resource",
  canonicalUrl: "https://example.com/resources/interview",
  publisher: "Fixture Publisher",
  type: "resource" as const,
  priceTier: "free" as const,
  language: "English",
  format: "article",
  publishedAt: "2026-01-01",
  updatedAt: "2026-09-01",
  availability: "available" as const,
};

function makeCandidate(overrides: Record<string, unknown> = {}) {
  const fields = {
    ...baseFields,
    ...((overrides.fields as Record<string, unknown> | undefined) ?? {}),
  };
  return candidate.parse({
    sourceUrl: fields.canonicalUrl,
    fetchedAt: now.toISOString(),
    acquisitionMethod: "firecrawl-scrape",
    usageBasis: "fact",
    launchPages: ["best-coding"],
    review: { status: "pending", reason: "review", reviewedAt: null },
    ...overrides,
    fields,
    contentHash: digest(JSON.stringify(fields)),
  });
}

describe("prompt 21 staging, policy, and reporting", () => {
  it("assigns factual usage, canonicalizes tracking URLs, and blocks LINK-ONLY acquisition", () => {
    const staged = stage(
      {
        ...baseFields,
        canonicalUrl: "https://example.com/resources/interview?utm_medium=test",
      },
      "https://example.com/resources/interview?gclid=test",
      "firecrawl-scrape",
      now.toISOString(),
      ["best-coding"],
    );
    expect(staged.usageBasis).toBe("fact");
    expect(staged.sourceUrl).toBe("https://example.com/resources/interview");
    expect(() =>
      stage(
        { ...baseFields, canonicalUrl: "https://roadmap.sh/backend" },
        "https://roadmap.sh/backend",
        "firecrawl-scrape",
        now.toISOString(),
      ),
    ).toThrow("link-only-acquisition-refused");
    expect(() =>
      stage(
        baseFields,
        "https://openai.com/resources/interview",
        "firecrawl-scrape",
        now.toISOString(),
      ),
    ).toThrow("cross-domain-canonical-review-required");
  });

  it("scores every curation rejection independently and writes only fact-derived prose", () => {
    const eligible = makeCandidate();
    expect(score(eligible, now)).toEqual({
      score: 5,
      eligible: true,
      reasons: [],
    });
    const incomplete = makeCandidate({
      launchPages: [],
      fetchedAt: "2026-08-01T00:00:00.000Z",
      fields: {
        availability: "unknown",
        publisher: null,
        type: null,
        priceTier: null,
        language: null,
      },
    });
    expect(score(incomplete, now).reasons).toEqual([
      "no-launch-relevance",
      "availability-unverified",
      "publisher-unverified",
      "metadata-incomplete",
      "stale-evidence",
    ]);
    expect(originalDescription(eligible)).toBe(
      "Synthetic Interview Resource is a resource published by Fixture Publisher. Access is free.",
    );
    expect(() => originalDescription(incomplete)).toThrow(
      "metadata-incomplete",
    );
  });

  it("keeps undated company AI policy evidence explicitly unverified", () => {
    const mapped = companyFromFacts(
      {
        company: "Fixture Company",
        sourceUrl: "https://example.com/resources/hiring",
        observedAt: now.toISOString(),
        rounds: [{ name: "Screen", format: "video", durationMinutes: null }],
      },
      [
        {
          company: "Fixture Company",
          allowsAI: "yes",
          aiPolicyNotes: "No dated primary rule.",
          sourceUrl: "https://example.com/resources/policy",
          sourceDate: null,
          verifiedAt: "2026-09-26",
          evidenceStatus: "verified_primary",
          roundsAffected: [],
          contentHash: `sha256:${"a".repeat(64)}`,
          stalenessWindowDays: 30,
        },
      ],
      "21000000-0000-4000-8000-000000000001",
    );
    expect(mapped.data.allowsAI).toBe("unknown");
    expect(mapped.data.verificationStatus).toBe("unverified");
    expect(mapped.policyEvidence).toEqual([
      expect.objectContaining({ evidenceStatus: "unverified" }),
    ]);
    expect(mapped.evidence.policyDateBasis).toBe("observation-only-unverified");
  });

  it("reports database-equivalent page counts and all listing types, including unknown", () => {
    const candidate = makeCandidate();
    const sourceFacts = candidate.fields;
    const listing = {
      kind: "listing" as const,
      data: {
        slug: "synthetic-interview-resource",
        title: sourceFacts.title,
        description: originalDescription(candidate),
        url: sourceFacts.canonicalUrl,
        type: "resource" as const,
        difficulty: "beginner",
        priceModel: "free" as const,
        priceMinor: null,
        currency: null,
        featured: false,
        sponsored: false,
        disclosure: null,
        sourceRepo: null,
        sourceCommit: null,
        license: null,
        lastSynced: now.toISOString(),
        contentMode: "original" as const,
        attribution: {
          sourceUrl: sourceFacts.canonicalUrl,
          party: "Fixture Publisher",
          notice: "",
          licenseSnapshotHash: null,
          acquisitionMethod: "firecrawl" as const,
          contentHash: digest(JSON.stringify(sourceFacts)),
          modificationNote: "PrepKit wrote this description from facts.",
          section: "directory" as const,
        },
        categories: [],
        tags: [],
        roles: [],
        languages: [],
      },
      evidence: {
        sourceUrl: sourceFacts.canonicalUrl,
        fetchedAt: now.toISOString(),
        acquisitionMethod: "firecrawl-scrape" as const,
        contentHash: digest(JSON.stringify(sourceFacts)),
        usageBasis: "fact" as const,
        reviewedAt: now.toISOString(),
        reason: "Synthetic test evidence",
        linkCheckedAt: now.toISOString(),
        linkStatus: "healthy" as const,
        launchPages: ["best-coding"],
        sourceFacts,
      },
    };
    const report = seedCoverage(
      [
        {
          id: "best-coding",
          family: "best",
          name: "coding",
          firstTranche: true,
          minimum: { listings: 1, types: 1, publishers: 1 },
        },
      ],
      [listing],
      now,
    );
    expect(report.counts).toEqual({
      listings: 1,
      companies: 0,
      questions: 0,
      roadmaps: 0,
    });
    expect(report.listingTypes).toMatchObject({ resource: 1, course: 0 });
    expect(Object.keys(report.listingTypes)).toHaveLength(10);
    expect(report.listingTypes.unknown).toBe(0);
    expect(report.pages[0]).toMatchObject({
      approvedCounts: { listings: 1, types: 1, publishers: 1 },
      numericMinimumMet: true,
      launchEligible: false,
    });
    expect(report.shortfalls).toEqual({
      listings: 499,
      companies: 60,
      questions: 500,
    });
    const unknown = seedCoverage(
      report.pages,
      [
        {
          ...listing,
          data: { ...listing.data, publisher: null, type: "unknown" },
        },
      ],
      now,
    );
    expect(unknown.pages[0]?.approvedCounts).toMatchObject({
      types: 0,
      publishers: 0,
    });
    expect(() => seedCoverage([], [listing], now)).toThrow(
      "unknown-coverage-page",
    );
    expect(canonicalUrl(listing.data.url)).toBe(listing.data.url);
    expect(() =>
      listingData.parse({
        ...listing.data,
        attribution: {
          ...listing.data.attribution,
          acquisitionMethod: "manual",
        },
      }),
    ).toThrow("Invalid factual provenance");
  });
});
