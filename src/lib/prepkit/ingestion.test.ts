import { describe, expect, it, vi } from "vitest";

import {
  INGESTION_ERROR_MESSAGE_KEYS,
  INGESTION_LIMITS,
  INGESTION_SOURCES,
  IngestionError,
  assertDerivedWriteAllowed,
  assertSourceIngestible,
  buildAttribution,
  cleanTitle,
  gitBlobSha,
  hashRecord,
  isIngestionSourceId,
  isIngestionStale,
  isPermanentlyLinkOnly,
  markdownToPlainText,
  repositoryUrl,
  requiredLicenseText,
  safePublicHttpsUrl,
  sanitizeErrorSummary,
  sha256Hex,
  sourceFileUrl,
  stableUuid,
} from "./ingestion";

const primer = INGESTION_SOURCES["system-design-primer"];
const registry = {
  id: primer.id,
  repositoryUrl: repositoryUrl(primer),
  licenseId: primer.licenseId,
  classification: primer.classification,
};

describe("source ingestion policy and provenance contract", () => {
  it("locks all fourteen pins, digest shapes, classifications, and error translations", () => {
    expect(Object.values(INGESTION_SOURCES)).toHaveLength(14);
    for (const source of Object.values(INGESTION_SOURCES)) {
      expect(source.pinnedCommit).toMatch(/^[a-f0-9]{40}$/);
      expect(source.licenseSha256).toMatch(/^[a-f0-9]{64}$/);
      expect(isIngestionSourceId(source.id)).toBe(true);
      expect(source.maxFiles).toBeGreaterThan(0);
    }
    expect(isIngestionSourceId(null)).toBe(false);
    expect(isIngestionSourceId("developer-roadmap")).toBe(false);
    expect(Object.keys(INGESTION_ERROR_MESSAGE_KEYS)).toHaveLength(12);
  });

  it.each([
    [{ sourceId: "developer-roadmap" }],
    [{ sourceId: "neetcode-io" }],
    [{ repository: "KAMRANAHMEDSE/DEVELOPER-ROADMAP" }],
    [{ url: "https://roadmap.sh/backend" }],
    [{ url: "https://sub.neetcode.io/roadmap" }],
    [{ url: "https://github.com/kamranahmedse/developer-roadmap/tree/master" }],
  ])("permanently refuses LINK-ONLY target %j", (target) => {
    expect(isPermanentlyLinkOnly(target)).toBe(true);
  });

  it("does not misclassify malformed or unrelated targets as link-only", () => {
    expect(isPermanentlyLinkOnly({ url: "://bad" })).toBe(false);
    expect(isPermanentlyLinkOnly({ url: "https://example.org" })).toBe(false);
    expect(isPermanentlyLinkOnly({})).toBe(false);
  });

  it("fails closed for every registry mismatch and accepts exact permissive rows", () => {
    expect(() => assertSourceIngestible(primer, registry)).not.toThrow();
    const share = INGESTION_SOURCES["coding-interview-university"];
    expect(() =>
      assertSourceIngestible(share, {
        id: share.id,
        repositoryUrl: repositoryUrl(share),
        licenseId: share.licenseId,
        classification: share.classification,
      }),
    ).not.toThrow();
    const errors: Array<[unknown, string]> = [
      [null, "source-unregistered"],
      [{ ...registry, classification: "LINK_ONLY" }, "link-only-source"],
      [{ ...registry, classification: "UNVERIFIED_BLOCKED" }, "blocked-source"],
      [{ ...registry, licenseId: "mit" }, "registry-mismatch"],
      [
        { ...registry, repositoryUrl: "https://github.com/example/wrong" },
        "registry-mismatch",
      ],
    ];
    for (const [row, code] of errors) {
      try {
        assertSourceIngestible(primer, row as typeof registry | null);
        throw new Error("expected refusal");
      } catch (error) {
        expect(error).toMatchObject({ code });
      }
    }
    expect(() =>
      assertSourceIngestible(
        { ...primer, owner: "kamranahmedse", repo: "developer-roadmap" },
        registry,
      ),
    ).toThrowError(expect.objectContaining({ code: "link-only-source" }));
  });

  it("enforces derived partition and destination rules under every classification", () => {
    expect(() =>
      assertDerivedWriteAllowed("EMBED_WITH_ATTRIBUTION", "directory", [
        "https://example.org/a",
      ]),
    ).not.toThrow();
    expect(() =>
      assertDerivedWriteAllowed("SHARE_ALIKE_SECTION", "share-alike", []),
    ).not.toThrow();
    expect(() =>
      assertDerivedWriteAllowed("LINK_ONLY", "directory", []),
    ).toThrowError(expect.objectContaining({ code: "link-only-source" }));
    expect(() =>
      assertDerivedWriteAllowed("SHARE_ALIKE_SECTION", "directory", []),
    ).toThrowError(expect.objectContaining({ code: "registry-mismatch" }));
    expect(() =>
      assertDerivedWriteAllowed("EMBED_WITH_ATTRIBUTION", "share-alike", []),
    ).toThrowError(expect.objectContaining({ code: "registry-mismatch" }));
    expect(() =>
      assertDerivedWriteAllowed("EMBED_WITH_ATTRIBUTION", "directory", [
        "https://neetcode.io/practice",
      ]),
    ).toThrowError(expect.objectContaining({ code: "link-only-source" }));
  });

  it.each([
    ["https://example.org/path?q=1", "https://example.org/path?q=1"],
    [" http://example.org ", null],
    ["https://u:p@example.org", null],
    ["https://localhost/x", null],
    ["https://service.internal/x", null],
    ["https://singlelabel/x", null],
    ["https://10.0.0.1/x", null],
    ["https://100.63.255.255/x", "https://100.63.255.255/x"],
    ["https://100.64.0.1/x", null],
    ["https://100.127.255.255/x", null],
    ["https://100.128.0.1/x", "https://100.128.0.1/x"],
    ["https://127.0.0.1/x", null],
    ["https://169.254.1.1/x", null],
    ["https://172.20.0.1/x", null],
    ["https://192.168.1.1/x", null],
    ["https://192.0.0.1/x", null],
    ["https://192.0.1.1/x", "https://192.0.1.1/x"],
    ["https://192.0.2.1/x", null],
    ["https://198.51.100.1/x", null],
    ["https://203.0.113.1/x", null],
    ["https://224.0.0.1/x", null],
    ["https://[::1]/x", null],
    ["not a url", null],
  ])("normalizes or rejects outbound URL %s", (raw, expected) => {
    expect(safePublicHttpsUrl(raw)).toBe(expected);
  });

  it("rejects malformed numeric hosts, long hosts, long URLs, and accepts public IP literals", () => {
    expect(safePublicHttpsUrl("https://999.1.1.1/x")).toBeNull();
    expect(safePublicHttpsUrl(`https://${"a".repeat(254)}.org`)).toBeNull();
    expect(
      safePublicHttpsUrl(`https://example.org/${"x".repeat(2050)}`),
    ).toBeNull();
    expect(safePublicHttpsUrl("https://8.8.8.8/x")).toBe("https://8.8.8.8/x");
    expect(safePublicHttpsUrl("https://[2001:4860:4860::8888]/x")).toBe(
      "https://[2001:4860:4860::8888]/x",
    );
  });

  it("sanitizes Markdown, HTML, scripts, entities, links, bidi controls, and bounds output", () => {
    const dirty =
      "<!--x--> # **Hello** <script>alert(1)</script> [safe](https://example.org) ![drop](x) `code` &amp; <b>world</b>\u202E";
    expect(markdownToPlainText(dirty, 200)).toBe("Hello safe code & world");
    expect(markdownToPlainText("one two three four", 10)).toBe("one two…");
    expect(markdownToPlainText("abcdefghijk", 5)).toBe("abcd…");
    expect(cleanTitle("## _Title_ <i>x</i>")).toBe("Title x");
  });

  it("makes hashes and UUIDs stable regardless of object key order", () => {
    const bytes = new TextEncoder().encode("fixture");
    expect(sha256Hex(bytes)).toHaveLength(64);
    expect(gitBlobSha(bytes)).toMatch(/^[a-f0-9]{40}$/);
    expect(hashRecord({ b: 2, a: [{ z: 1, y: 2 }] })).toBe(
      hashRecord({ a: [{ y: 2, z: 1 }], b: 2 }),
    );
    expect(stableUuid("source", "key")).toMatch(/^[a-f0-9-]{36}$/);
    expect(stableUuid("source", "key")).toBe(stableUuid("source", "key"));
  });

  it("builds complete attribution and bounded entity attribution", () => {
    const input = {
      commit: primer.pinnedCommit,
      sourcePath: "README.md",
      sourceUrl: sourceFileUrl(primer, primer.pinnedCommit, "README.md"),
      contentHash: sha256Hex("body"),
      licenseName: "CC BY 4.0",
      licenseUrl: "https://creativecommons.org/licenses/by/4.0/legalcode",
      licenseText: "Minimal fixture notice.",
      licenseSha256: primer.licenseSha256,
    };
    const attribution = buildAttribution(primer, input);
    expect(attribution.payload).toMatchObject({
      author: primer.creator,
      repositoryUrl: repositoryUrl(primer),
      licenseName: input.licenseName,
      licenseUrl: input.licenseUrl,
      licenseText: input.licenseText,
      sourceCommit: primer.pinnedCommit,
      section: "directory",
    });
    expect(Object.keys(attribution.entity)).toHaveLength(8);
    expect(
      sourceFileUrl(primer, primer.pinnedCommit, "a b/file.md", "tree"),
    ).toContain("a%20b/file.md");
  });

  it("requires a renderable license notice", () => {
    expect(requiredLicenseText(primer, "  fixture license  ")).toBe(
      "fixture license",
    );
    const announced = INGESTION_SOURCES["free-programming-books"];
    expect(requiredLicenseText(announced, "ignored")).toBe(
      announced.requiredNotice,
    );
    expect(() =>
      requiredLicenseText({ ...primer, requiredNotice: "" }, "ignored"),
    ).toThrowError(expect.objectContaining({ code: "license-mismatch" }));
    expect(() =>
      requiredLicenseText(
        {
          ...primer,
          requiredNotice: "x".repeat(INGESTION_LIMITS.maxNoticeLength + 1),
        },
        "ignored",
      ),
    ).toThrowError(IngestionError);
  });

  it("uses a fixed clock for staleness and removes secrets from errors", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-09-26T00:00:00.000Z"));
    expect(isIngestionStale(null)).toBe(true);
    expect(isIngestionStale(new Date("2026-09-25T00:00:00.000Z"))).toBe(false);
    expect(isIngestionStale(new Date("2025-01-01T00:00:00.000Z"))).toBe(true);
    vi.useRealTimers();
    const cleaned = sanitizeErrorSummary(
      `Bearer secret https://example.org ghp_${"a".repeat(24)} postgres://user:pass@host/db`,
    );
    expect(cleaned).toBe("Bearer <token> <url> <token> <database-url>");
    expect(sanitizeErrorSummary("x".repeat(600))).toHaveLength(500);
  });
});
