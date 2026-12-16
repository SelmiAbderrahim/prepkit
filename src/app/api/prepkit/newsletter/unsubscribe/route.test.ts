// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const { unsubscribeNewsletter, verifyNewsletterToken, NewsletterError } =
  vi.hoisted(() => ({
    unsubscribeNewsletter: vi.fn(),
    verifyNewsletterToken: vi.fn(),
    NewsletterError: class NewsletterError extends Error {},
  }));

vi.mock("@/server/prepkit/newsletter", () => ({
  unsubscribeNewsletter,
  NewsletterError,
}));
vi.mock("@/server/prepkit/newsletter-tokens", () => ({
  verifyNewsletterToken,
}));
vi.mock("@/server/db/client", () => ({ db: { fixture: true } }));

import { GET, POST } from "./route";

const token = "synthetic-manage-token-that-is-long-enough";

beforeEach(() => {
  vi.clearAllMocks();
  verifyNewsletterToken.mockReturnValue({ purpose: "manage" });
  unsubscribeNewsletter.mockResolvedValue({ status: "unsubscribed" });
});

describe("RFC 8058 newsletter unsubscribe route", () => {
  it.each(["", "short", "x".repeat(513)])(
    "rejects malformed token %j",
    async (candidate) => {
      const response = await POST(
        new Request(
          `http://localhost/api/prepkit/newsletter/unsubscribe?token=${candidate}`,
        ),
      );
      expect(response.status).toBe(400);
      expect(response.headers.get("referrer-policy")).toBe("no-referrer");
      expect(verifyNewsletterToken).not.toHaveBeenCalled();
    },
  );

  it("rejects a missing token query parameter", async () => {
    const response = await POST(
      new Request("http://localhost/api/prepkit/newsletter/unsubscribe"),
    );
    expect(response.status).toBe(400);
    expect(verifyNewsletterToken).not.toHaveBeenCalled();
  });

  it("rejects a token without a valid manage signature", async () => {
    verifyNewsletterToken.mockReturnValue(null);
    const response = await POST(
      new Request(
        `http://localhost/api/prepkit/newsletter/unsubscribe?token=${token}`,
      ),
    );
    expect(response.status).toBe(400);
    expect(verifyNewsletterToken).toHaveBeenCalledWith(token, "manage");
  });

  it("performs an idempotent one-click unsubscribe", async () => {
    const response = await POST(
      new Request(
        `http://localhost/api/prepkit/newsletter/unsubscribe?token=${token}`,
      ),
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(unsubscribeNewsletter).toHaveBeenCalledWith(
      { fixture: true },
      token,
    );
  });

  it("keeps inactive and absent subscribers enumeration-safe", async () => {
    unsubscribeNewsletter.mockRejectedValue(new NewsletterError("inactive"));
    expect(
      (
        await POST(
          new Request(
            `http://localhost/api/prepkit/newsletter/unsubscribe?token=${token}`,
          ),
        )
      ).status,
    ).toBe(200);
  });

  it("returns a retryable status for an unexpected storage failure", async () => {
    unsubscribeNewsletter.mockRejectedValue(new TypeError("synthetic"));
    expect(
      (
        await POST(
          new Request(
            `http://localhost/api/prepkit/newsletter/unsubscribe?token=${token}`,
          ),
        )
      ).status,
    ).toBe(503);
  });

  it("does not permit GET mutation", () => {
    const response = GET();
    expect(response.status).toBe(405);
    expect(response.headers.get("allow")).toBe("POST");
    expect(response.headers.get("cache-control")).toBe("no-store");
  });
});
