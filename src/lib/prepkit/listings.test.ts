import { describe, expect, it } from "vitest";

import {
  LISTING_STATUSES,
  LISTING_TRANSITIONS,
  canTransitionListing,
  listingAttribution,
  listingData,
  listingSearch,
  listingSlug,
} from "./listings";
import { LISTING_TYPE_IDS } from "./registries";

const sha = "a".repeat(64);
const commit = "b".repeat(40);

function validListing(overrides: Record<string, unknown> = {}) {
  return {
    slug: "fixture-resource",
    title: "Fixture Resource",
    description: "An original description written for a deterministic fixture.",
    url: "https://example.invalid/resource",
    type: "resource",
    difficulty: "medium",
    priceModel: "free",
    priceMinor: 0,
    currency: "USD",
    featured: false,
    sponsored: false,
    disclosure: null,
    sourceRepo: "tech-interview-handbook",
    sourceCommit: null,
    license: "mit",
    lastSynced: null,
    contentMode: "original",
    attribution: {
      sourceUrl: "https://example.invalid/source",
      party: "Synthetic Fixture Publisher",
      notice: "Synthetic test fixture; no licensed body content.",
      licenseSnapshotHash: null,
      acquisitionMethod: "manual",
      contentHash: null,
      modificationNote: "Created for automated tests.",
      section: "directory",
    },
    categories: ["algorithms"],
    tags: ["arrays"],
    roles: ["software-engineer"],
    languages: ["typescript"],
    ...overrides,
  };
}

describe("listing moderation contract", () => {
  it("covers every legal and illegal transition, including idempotent writes", () => {
    expect(LISTING_STATUSES).toEqual([
      "pending",
      "approved",
      "rejected",
      "retired",
    ]);
    for (const from of LISTING_STATUSES) {
      for (const to of LISTING_STATUSES) {
        expect(canTransitionListing(from, to), `${from} -> ${to}`).toBe(
          from === to || LISTING_TRANSITIONS[from].includes(to),
        );
      }
    }
  });
});

describe("listing validation contract", () => {
  it("represents unknown facts without inventing a publisher, price or difficulty", () => {
    const data = listingData.parse(
      validListing({
        publisher: null,
        type: "unknown",
        difficulty: "unknown",
        priceModel: "unknown",
        priceMinor: null,
        currency: null,
      }),
    );
    expect(data).toMatchObject({
      publisher: null,
      type: "unknown",
      difficulty: "unknown",
      priceModel: "unknown",
      priceMinor: null,
      currency: null,
    });
    expect(
      listingSearch.parse({
        type: "unknown",
        difficulty: "unknown",
        price: "unknown",
      }),
    ).toMatchObject({
      // Prompt 61 P3.5: facet input normalizes to a value list.
      type: ["unknown"],
      difficulty: ["unknown"],
      price: ["unknown"],
    });
    expect(
      listingData.safeParse({ ...data, priceMinor: 0, currency: "USD" })
        .success,
    ).toBe(false);
  });
  it.each(LISTING_TYPE_IDS)("accepts the %s listing type", (type) => {
    expect(listingData.parse(validListing({ type })).type).toBe(type);
  });

  it("normalizes and deduplicates every facet without changing money units", () => {
    const parsed = listingData.parse(
      validListing({
        priceModel: "paid",
        priceMinor: 12_345,
        categories: ["system-design", "algorithms", "algorithms"],
        tags: ["trees", "arrays", "trees"],
        roles: ["software-engineer", "backend-engineer"],
        languages: ["typescript", "typescript"],
      }),
    );
    expect(parsed.priceMinor).toBe(12_345);
    expect(parsed.currency).toBe("USD");
    expect(parsed.categories).toEqual(["algorithms", "system-design"]);
    expect(parsed.tags).toEqual(["arrays", "trees"]);
    expect(parsed.roles).toEqual(["backend-engineer", "software-engineer"]);
    expect(parsed.languages).toEqual(["typescript"]);
  });

  it.each([
    ["fractional price", { priceMinor: 1.5 }],
    ["negative price", { priceMinor: -1 }],
    ["free non-zero price", { priceMinor: 1 }],
    ["price without currency", { currency: null }],
    ["currency without price", { priceMinor: null }],
    ["lowercase currency", { currency: "usd" }],
    ["sponsored without disclosure", { sponsored: true }],
  ])("rejects %s", (_label, overrides) => {
    expect(listingData.safeParse(validListing(overrides)).success).toBe(false);
  });

  it("requires the complete immutable provenance payload for derived records", () => {
    const derived = validListing({
      contentMode: "derived",
      sourceCommit: commit,
      lastSynced: "2026-09-25T12:00:00.000Z",
      attribution: {
        ...validListing().attribution,
        acquisitionMethod: "git",
        contentHash: sha,
        licenseSnapshotHash: sha,
      },
    });
    expect(listingData.safeParse(derived).success).toBe(true);
    for (const [field, value] of [
      ["sourceCommit", null],
      ["lastSynced", null],
    ] as const) {
      expect(
        listingData.safeParse({ ...derived, [field]: value }).success,
      ).toBe(false);
    }
    for (const field of ["contentHash", "licenseSnapshotHash"] as const) {
      expect(
        listingData.safeParse({
          ...derived,
          attribution: { ...derived.attribution, [field]: null },
        }).success,
      ).toBe(false);
    }
  });

  it("requires every attribution field and rejects hidden additions", () => {
    const attribution = validListing().attribution;
    expect(listingAttribution.parse(attribution)).toEqual(attribution);
    for (const field of Object.keys(attribution)) {
      const incomplete = { ...attribution } as Record<string, unknown>;
      delete incomplete[field];
      expect(listingAttribution.safeParse(incomplete).success, field).toBe(
        false,
      );
    }
    expect(
      listingAttribution.safeParse({ ...attribution, body: "not permitted" })
        .success,
    ).toBe(false);
  });

  it.each(["Admin", "two--hyphens", "trailing-", "contains space", "éclair"])(
    "rejects invalid stable slug %s",
    (slug) => {
      expect(listingSlug.safeParse(slug).success).toBe(false);
    },
  );

  it("rejects credential-bearing and non-http URLs", () => {
    for (const url of [
      "ftp://example.invalid/file",
      "https://user:pass@example.invalid/file",
      "not a url",
    ]) {
      expect(listingData.safeParse(validListing({ url })).success).toBe(false);
    }
  });

  it("returns strict, bounded Zod errors for search", () => {
    expect(listingSearch.parse({})).toEqual({ query: "", limit: 20 });
    expect(listingSearch.safeParse({ extra: true }).success).toBe(false);
    expect(listingSearch.safeParse({ limit: 0 }).success).toBe(false);
    expect(listingSearch.safeParse({ query: "x".repeat(161) }).success).toBe(
      false,
    );
  });
});
