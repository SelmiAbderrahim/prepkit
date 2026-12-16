import { describe, expect, it } from "vitest";

import { maskEmail, redact, urlOrigin } from "./redact";

describe("redact", () => {
  it("masks dashed SSNs", () => {
    expect(redact("SSN: 123-45-6789 done")).toBe("SSN: [REDACTED:ssn] done");
  });

  it("masks 9-digit SSNs without leaking surrounding digits", () => {
    expect(redact("id=123456789")).toBe("id=[REDACTED:ssn]");
  });

  it("does not over-match dates", () => {
    expect(redact("Issued 2026-06-21")).toBe("Issued 2026-06-21");
  });

  it("masks card-like 16-digit runs", () => {
    expect(redact("Card 4242 4242 4242 4242 charged")).toContain(
      "[REDACTED:card]",
    );
  });

  it("masks API-key shapes", () => {
    expect(redact("key=re_abcdef1234567890abc")).toBe("key=[REDACTED:apiKey]");
    expect(redact("Bearer sk_test_abcdef1234567890")).toBe(
      "Bearer [REDACTED:apiKey]",
    );
  });

  it("masks JWT-like triple-segment tokens", () => {
    const jwt = "abcdefghijklmnop.qrstuvwxyzabcdef.0123456789abcdef0123";
    expect(redact(jwt)).toBe("[REDACTED:jwt]");
  });

  it("leaves regular prose untouched", () => {
    expect(redact("Your purchase is confirmed.")).toBe(
      "Your purchase is confirmed.",
    );
  });
});

describe("maskEmail", () => {
  it("keeps first/last + full domain", () => {
    expect(maskEmail("alice@example.com")).toBe("a***e@example.com");
  });

  it("handles very short local parts", () => {
    expect(maskEmail("a@x.io")).toBe("a***@x.io");
  });

  it("returns *** for malformed input", () => {
    expect(maskEmail("not-an-email")).toBe("***");
  });
});

describe("urlOrigin", () => {
  it("strips path + query", () => {
    expect(urlOrigin("https://app.local/claim?token=secret")).toBe(
      "https://app.local",
    );
  });

  it("falls back gracefully on garbage", () => {
    expect(urlOrigin("definitely not a url")).toBe("[invalid-url]");
  });
});
