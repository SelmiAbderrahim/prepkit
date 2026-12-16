import { describe, expect, it } from "vitest";

import {
  SEO_FAMILIES,
  SITEMAP_PAGE_SIZE,
  escapeXml,
  isReferenceOnlyListing,
  isThinMetadataListing,
  renderedListingEditorial,
} from "./seo";

describe("PrepKit technical SEO primitives", () => {
  it("escapes every XML-significant character without changing ordinary text", () => {
    expect(escapeXml(`A&B <guide> \"quoted\" 'title'`)).toBe(
      "A&amp;B &lt;guide&gt; &quot;quoted&quot; &apos;title&apos;",
    );
    expect(escapeXml("software interview prep")).toBe(
      "software interview prep",
    );
  });

  it("keeps every sitemap shard below the protocol limit", () => {
    expect(SITEMAP_PAGE_SIZE).toBeGreaterThan(0);
    expect(SITEMAP_PAGE_SIZE).toBeLessThan(50_000);
    expect(SEO_FAMILIES).toEqual([
      "pages",
      "listings",
      "companies",
      "questions",
      "roadmaps",
      "programmatic",
      "legal",
    ]);
  });

  it.each([
    ["https://roadmap.sh/backend", null, true],
    ["https://neetcode.io/practice", null, true],
    ["https://example.invalid/guide", "developer-roadmap", true],
    ["https://example.invalid/original", null, false],
  ] as const)(
    "classifies reference-only URL %s with source %s",
    (url, sourceRepo, expected) => {
      expect(isReferenceOnlyListing({ url, sourceRepo })).toBe(expected);
    },
  );

  it.each([
    ["free-programming-books", "https://book.invalid/a", true],
    ["awesome-go", "https://github.com/quii/learn-go-with-tests", true],
    ["awesome-python", "https://github.com/keon/algorithms", true],
    ["awesome-rust", "https://github.com/yevh/rust-security-handbook", true],
    [
      "tech-interview-handbook",
      "https://www.techinterviewhandbook.org/x/",
      false,
    ],
    [null, "https://example.invalid/original", false],
    // Link-only records are already utility pages; not double-classified.
    ["free-programming-books", "https://roadmap.sh/backend", false],
  ] as const)(
    "classifies %s (%s) as a thin metadata-only page: %s",
    (sourceRepo, url, expected) => {
      expect(isThinMetadataListing({ sourceRepo, url })).toBe(expected);
    },
  );

  it("never renders stored notes for metadata-only or link-only sources", () => {
    const editorial = { sourceContentHash: "a".repeat(64) };
    const attribution = { contentHash: "a".repeat(64) };
    for (const listing of [
      { sourceRepo: "free-programming-books", url: "https://book.invalid/a" },
      { sourceRepo: "awesome-go", url: "https://github.com/quii/x" },
      { sourceRepo: null, url: "https://roadmap.sh/backend" },
    ])
      expect(
        renderedListingEditorial({ ...listing, editorial, attribution }),
      ).toBeNull();
    // A stale or invalid binding renders nothing for any other source too.
    expect(
      renderedListingEditorial({
        sourceRepo: "tech-interview-handbook",
        url: "https://www.techinterviewhandbook.org/x/",
        editorial,
        attribution: { contentHash: "b".repeat(64) },
      }),
    ).toBeNull();
  });
});
