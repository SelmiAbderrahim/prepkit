/** @vitest-environment node */
import { describe, expect, it } from "vitest";
import {
  catalogReview,
  validateCatalogReview,
} from "../../../scripts/prepkit-seed/repository-catalog";

describe("reviewed repository catalog", () => {
  const entry = {
    sourceId: "free-programming-books" as const,
    sourceKey: "book:example",
    kind: "listing" as const,
    contentHash: "a".repeat(64),
    title: "Example book",
    url: "https://example.com/book",
  };
  const entries = [entry];
  const pending = {
    version: 1,
    entries: entries.map((entry) => ({
      ...entry,
      review: { status: "pending", reason: "Awaiting review" },
      link: null,
    })),
  };
  it("keeps acquired resources pending until explicit review", () => {
    expect(catalogReview.parse(pending).entries[0]?.review.status).toBe(
      "pending",
    );
    expect(() => validateCatalogReview(pending, entries)).not.toThrow();
  });
  it("rejects edited source hashes and omitted entries before writes", () => {
    expect(() =>
      validateCatalogReview({ ...pending, entries: [] }, entries),
    ).toThrow("catalog-source-mismatch");
    expect(() =>
      validateCatalogReview(
        {
          ...pending,
          entries: pending.entries.map((e) => ({
            ...e,
            contentHash: "b".repeat(64),
          })),
        },
        entries,
      ),
    ).toThrow("catalog-source-mismatch");
  });
  it("requires fresh healthy link evidence for publication", () => {
    const approved = {
      ...pending,
      entries: pending.entries.map((e) => ({
        ...e,
        review: {
          status: "approved",
          reason: "Reviewed licensed list metadata",
        },
      })),
    };
    expect(() =>
      validateCatalogReview(approved, entries, new Date("2026-10-01")),
    ).toThrow("catalog-link-review-required");
    const withLink = {
      ...approved,
      entries: approved.entries.map((e) => ({
        ...e,
        link: {
          url: e.url,
          status: "healthy",
          httpStatus: 200,
          checkedAt: "2026-09-30T12:00:00.000Z",
          reviewRequired: false,
        },
      })),
    };
    expect(() =>
      validateCatalogReview(withLink, entries, new Date("2026-10-01")),
    ).not.toThrow();
    expect(() =>
      validateCatalogReview(withLink, entries, new Date("2026-12-01")),
    ).toThrow("catalog-link-review-required");
  });
  it("fails closed on duplicate identities, link drift, and non-canonical URLs", () => {
    const link = {
      url: "https://example.com/book",
      status: "healthy",
      httpStatus: 200,
      checkedAt: "2026-09-30T12:00:00.000Z",
      reviewRequired: false,
    };
    const approved = (overrides: object, linkOverrides: object = {}) => ({
      version: 1,
      entries: entries.map((e) => ({
        ...e,
        ...overrides,
        review: { status: "approved", reason: "Reviewed licensed metadata" },
        link: { ...link, ...linkOverrides },
      })),
    });
    const at = new Date("2026-10-01");
    expect(() =>
      validateCatalogReview(
        { ...pending, entries: [...pending.entries, ...pending.entries] },
        [entry, entry],
      ),
    ).toThrow("catalog-source-mismatch");
    for (const drift of [
      { url: "https://example.com/moved" },
      { reviewRequired: true },
      { httpStatus: 301 },
      { httpStatus: null },
      { status: "moved" },
      { checkedAt: "2026-10-02T12:00:00.000Z" },
    ])
      expect(() =>
        validateCatalogReview(approved({}, drift), entries, at),
      ).toThrow("catalog-link-review-required");
    const tracked = "https://example.com/book?utm_source=list";
    expect(() =>
      validateCatalogReview(
        approved({ url: tracked }, { url: tracked }),
        [{ ...entry, url: tracked }],
        at,
      ),
    ).toThrow("catalog-canonical-review-required");
  });
});
