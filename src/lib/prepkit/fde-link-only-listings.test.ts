import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import companyPolicyRevisions from "../../../data/prepkit-seed/company-policy-revisions.json";
import {
  LINK_ONLY_LISTINGS_FILE,
  linkOnlyListingPlan,
  linkOnlyListingsFile,
  withinSource,
} from "../../../scripts/prepkit-seed/link-only-listings";
import { SOURCE_REPOSITORY_REGISTRY } from "./registries";
import { isReferenceOnlyListing, renderedListingEditorial } from "./seo";

const read = (file: string) =>
  readFileSync(path.join(process.cwd(), file), "utf8");
const raw = JSON.parse(read(LINK_ONLY_LISTINGS_FILE));

// Prompt 65 L.4: the Forward Deployed Engineering reading list.
describe("FDE link-only reading list", () => {
  const file = linkOnlyListingsFile.parse(raw);
  const plan = linkOnlyListingPlan(raw);

  it("validates every entry against a registered LINK_ONLY source", () => {
    expect(plan.issues).toEqual([]);
    expect(plan.listings).toHaveLength(file.entries.length);
    expect(file.entries.length).toBe(11);
    for (const listing of plan.listings) {
      const source = SOURCE_REPOSITORY_REGISTRY.find(
        (row) => row.id === listing.sourceRepo,
      );
      expect(source?.classification).toBe("LINK_ONLY");
      expect(source?.licenseId).toBe("non-redistributable");
      expect(listing.url.startsWith(source?.repositoryUrl ?? "-")).toBe(true);
    }
  });

  it("stores only a reviewed title, the URL and a PrepKit description", () => {
    for (const listing of plan.listings) {
      expect(listing.contentMode).toBe("original");
      expect(listing.attribution.acquisitionMethod).toBe("manual");
      expect(listing.attribution.contentHash).toBeNull();
      expect(listing.attribution.licenseSnapshotHash).toBeNull();
      expect(listing.sourceCommit).toBeNull();
      expect(listing.description.length).toBeLessThanOrEqual(500);
      expect(listing.description).toContain(
        "PrepKit stores only this title and the link.",
      );
      expect(`${listing.title} ${listing.description}`).not.toMatch(/[–—]/);
      expect(listing.roles).toEqual(["forward-deployed-engineer"]);
      expect(listing.tags).toEqual(["forward-deployed-engineering"]);
    }
  });

  it("keeps every entry reference-only: no notes, no sitemap, no derived pipeline", () => {
    for (const listing of plan.listings) {
      // `seoListings` drops reference-only rows from the sitemap, IndexNow
      // and the feed; the detail page is `utility` (noindex, follow).
      expect(isReferenceOnlyListing(listing)).toBe(true);
      expect(
        renderedListingEditorial({ ...listing, editorial: { any: "note" } }),
      ).toBeNull();
    }
    // Never part of the repository catalog manifest.
    const approved = read("data/prepkit-seed/approved.json");
    for (const listing of plan.listings) {
      expect(approved).not.toContain(listing.url);
      expect(approved).not.toContain(`"${listing.slug}"`);
    }
  });

  it("has a register row for each employer", () => {
    const registered = new Set(
      (companyPolicyRevisions.rows as { company: string }[]).map(
        (row) => row.company,
      ),
    );
    for (const entry of file.entries) {
      if (entry.sourceRepo.endsWith("-job-posts"))
        expect(registered.has(entry.publisher)).toBe(true);
    }
  });

  it("refuses a URL outside its source's origin or path (V.6 finding)", () => {
    for (const [url, source, ok] of [
      ["https://a16z.com/x", "https://a16z.com", true],
      ["https://a16z.com", "https://a16z.com", true],
      ["https://a16z.com.evil.example/x", "https://a16z.com", false],
      ["https://a16z.com:8443/x", "https://a16z.com", false],
      ["http://a16z.com/x", "https://a16z.com", false],
      [
        "https://jobs.lever.co/palantir/abc",
        "https://jobs.lever.co/palantir",
        true,
      ],
      [
        "https://jobs.lever.co/palantirfake/abc",
        "https://jobs.lever.co/palantir",
        false,
      ],
      ["https://elevenlabs.io/blog/post", "https://elevenlabs.io/blog/", true],
      ["https://elevenlabs.io/blogger", "https://elevenlabs.io/blog", false],
      ["not a url", "https://a16z.com", false],
    ] as const)
      expect(withinSource(url, source), url).toBe(ok);
    const changed = structuredClone(raw);
    changed.entries[0].url = `${changed.entries[0].url.replace(/^https:\/\/[^/]+/, (h: string) => `${h}.evil.example`)}`;
    expect(linkOnlyListingPlan(changed).issues).toContain(
      `url-outside-source:${changed.entries[0].slug}`,
    );
  });

  it("refuses an entry on a source that is not LINK_ONLY", () => {
    const changed = structuredClone(raw);
    changed.entries[0].sourceRepo = "engineering-playbook";
    expect(linkOnlyListingPlan(changed).issues).toContain(
      `source-not-link-only:${changed.entries[0].slug}`,
    );
  });
});
