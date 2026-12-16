// @vitest-environment node
import http from "node:http";
import https from "node:https";
import type { AddressInfo } from "node:net";
import { PassThrough } from "node:stream";

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import {
  assertPublicSubmissionUrl,
  badgeFailureReason,
  checkSubmissionBadge,
  containsPrepkitBadge,
  fetchBadgePage,
  isPublicAddress,
} from "./submission-badges";

let server: http.Server;
let origin: string;

beforeAll(async () => {
  server = http.createServer((request, response) => {
    const path = request.url ?? "/";
    if (path === "/ok") {
      response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      response.end(
        '<a data-prepkit-badge href="https://prepkit.example/en">Badge</a>',
      );
      return;
    }
    if (path === "/large") {
      response.writeHead(200, { "content-type": "text/html" });
      response.end("x".repeat(128));
      return;
    }
    if (path === "/slow") {
      response.writeHead(200, { "content-type": "text/html" });
      return;
    }
    if (path.startsWith("/redirect/")) {
      const count = Number(path.split("/").at(-1));
      response.writeHead(302, {
        location: count > 0 ? `/redirect/${count - 1}` : "/ok",
      });
      response.end();
      return;
    }
    if (path === "/redirect-missing") {
      response.writeHead(302);
      response.end();
      return;
    }
    if (path === "/compressed") {
      response.writeHead(200, {
        "content-type": "text/html",
        "content-encoding": "gzip",
      });
      response.end("not-really-gzip");
      return;
    }
    if (path === "/json") {
      response.writeHead(200, { "content-type": "application/json" });
      response.end("{}");
      return;
    }
    response.writeHead(503, { "content-type": "text/html" });
    response.end("unavailable");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  server.closeAllConnections();
  await new Promise<void>((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  );
});

const localOptions = {
  allowPrivateTestAddresses: true,
  lookup: async () => [{ address: "127.0.0.1", family: 4 as const }],
};

it("normalizes and bounds verifier failure reasons", () => {
  expect(badgeFailureReason("synthetic")).toBe("fetch_failed");
  expect(badgeFailureReason(new Error("x".repeat(150)))).toBe("x".repeat(100));
});

it("records a bounded generic reason for a non-Error verifier failure", async () => {
  const set = vi.fn(() => ({ where: vi.fn().mockResolvedValue(undefined) }));
  const values = vi.fn().mockResolvedValue(undefined);
  const tx = {
    update: vi.fn(() => ({ set })),
    insert: vi.fn(() => ({ values })),
  };
  const database = {
    select: vi.fn(() => ({
      from: vi.fn(() => ({
        where: vi.fn(() => ({
          limit: vi.fn().mockResolvedValue([
            {
              id: "42000000-0000-4000-8000-000000000042",
              listingKind: "free_with_badge",
              normalizedUrl: "https://fixture.example.invalid",
              status: "draft",
              badgeStatus: "pending",
              badgeVerifiedAt: null,
              badgeReviewRequired: false,
            },
          ]),
        })),
      })),
    })),
    transaction: vi.fn((work) => work(tx)),
  };
  await expect(
    checkSubmissionBadge(
      database as never,
      "42000000-0000-4000-8000-000000000042",
      {
        canonicalUrl: "https://prepkit.example",
        lookup: async () => Promise.reject("synthetic non-error failure"),
      },
    ),
  ).resolves.toEqual({ passed: false, status: "error" });
  expect(set).toHaveBeenCalledWith(
    expect.objectContaining({ badgeFailureReason: "fetch_failed" }),
  );
});

describe("submission badge SSRF and HTML contract", () => {
  it.each([
    ["8.8.8.8", true],
    ["1.1.1.1", true],
    ["0.0.0.0", false],
    ["10.0.0.1", false],
    ["100.64.0.1", false],
    ["127.0.0.1", false],
    ["169.254.1.1", false],
    ["172.16.0.1", false],
    ["172.31.255.255", false],
    ["192.0.0.1", false],
    ["192.0.2.1", false],
    ["192.168.1.1", false],
    ["198.18.0.1", false],
    ["198.51.100.1", false],
    ["203.0.113.1", false],
    ["224.0.0.1", false],
    ["255.255.255.255", false],
    ["2001:4860:4860::8888", true],
    ["::", false],
    ["::1", false],
    ["fc00::1", false],
    ["fd00::1", false],
    ["fe80::1", false],
    ["ff02::1", false],
    ["2001:db8::1", false],
    ["2001::1", false],
    ["2001:20::1", false],
    ["2002::1", false],
    ["3fff::1", false],
    ["64:ff9b::169.254.169.254", false],
    ["::169.254.169.254", false],
    ["::ffff:127.0.0.1", false],
    ["::ffff:7f00:1", false],
    ["0:0:0:0:0:ffff:7f00:1", false],
    ["::ffff:8.8.8.8", true],
    ["invalid", false],
  ])("classifies %s as public=%s", (address, expected) => {
    expect(isPublicAddress(address)).toBe(expected);
  });

  it("accepts only the canonical do-follow badge anchor", () => {
    const canonical = "https://prepkit.example";
    expect(
      containsPrepkitBadge(
        '<a class=x data-prepkit-badge href="https://prepkit.example/en">PrepKit</a>',
        canonical,
      ),
    ).toBe(true);
    expect(
      containsPrepkitBadge(
        "<a data-prepkit-badge='1' href='https://prepkit.example' rel='noopener'>ok</a>",
        canonical,
      ),
    ).toBe(true);
    expect(
      containsPrepkitBadge(
        "<a data-prepkit-badge href=https://prepkit.example>unquoted</a>",
        canonical,
      ),
    ).toBe(true);
    for (const html of [
      "<a>empty anchor</a>",
      '<a href="https://prepkit.example">missing marker</a>',
      "<a data-prepkit-badge>missing href</a>",
      '<a data-prepkit-badge href="">empty href</a>',
      '<a data-prepkit-badge href="not a URL">bad href</a>',
      '<a data-prepkit-badge href="https://wrong.example">wrong host</a>',
      '<a data-prepkit-badge href="https://prepkit.example" rel="nofollow">nofollow</a>',
      '<a data-prepkit-badge href="https://prepkit.example" rel="NOOPENER nofollow external">nofollow token</a>',
    ]) {
      expect(containsPrepkitBadge(html, canonical)).toBe(false);
    }
  });

  it("PK55-011 rejects non-HTTPS, credentials, metadata/private answers, and mixed DNS answers", async () => {
    await expect(
      assertPublicSubmissionUrl("http://example.com"),
    ).rejects.toThrow("https_required");
    await expect(
      assertPublicSubmissionUrl("https://user:pass@example.com"),
    ).rejects.toThrow("https_required");
    await expect(
      assertPublicSubmissionUrl("https://example.com", {
        lookup: async () => [],
      }),
    ).rejects.toThrow("dns_empty");
    await expect(
      assertPublicSubmissionUrl("https://example.com", {
        lookup: async () => [{ address: "127.0.0.1", family: 4 }],
      }),
    ).rejects.toThrow("private_address");
    await expect(
      assertPublicSubmissionUrl("https://metadata.google.internal", {
        lookup: async () => [{ address: "169.254.169.254", family: 4 }],
      }),
    ).rejects.toThrow("private_address");
    await expect(
      assertPublicSubmissionUrl("https://example.com", {
        lookup: async () => [
          { address: "8.8.8.8", family: 4 },
          { address: "10.0.0.1", family: 4 },
        ],
      }),
    ).rejects.toThrow("private_address");
    await expect(
      assertPublicSubmissionUrl("https://8.8.8.8"),
    ).resolves.toBeUndefined();
    await expect(
      assertPublicSubmissionUrl("https://localhost"),
    ).rejects.toThrow("private_address");
    await expect(fetchBadgePage("https://user:pass@8.8.8.8")).rejects.toThrow(
      "credentials_forbidden",
    );
    await expect(fetchBadgePage("ftp://8.8.8.8/file")).rejects.toThrow(
      "https_required",
    );
  });

  it("fetches HTML from the local fixture and re-resolves every redirect", async () => {
    let resolutions = 0;
    const fixtureUrl = origin.replace("127.0.0.1", "fixture.local");
    await expect(
      fetchBadgePage(`${fixtureUrl}/redirect/2`, {
        ...localOptions,
        lookup: async () => {
          resolutions += 1;
          return [{ address: "127.0.0.1", family: 4 }];
        },
      }),
    ).resolves.toContain("data-prepkit-badge");
    expect(resolutions).toBe(4);
  });

  it("PK55-011 applies one wall-clock deadline to hanging DNS and trickled bodies", async () => {
    await expect(
      fetchBadgePage("https://fixture.example/hang", {
        lookup: async () => new Promise(() => {}),
        totalTimeoutMs: 15,
      }),
    ).rejects.toThrow("timeout");
    await expect(
      fetchBadgePage(`${origin}/slow`, {
        ...localOptions,
        timeoutMs: 1_000,
        totalTimeoutMs: 15,
      }),
    ).rejects.toThrow("timeout");
  });

  it("pins HTTPS requests without touching the live network", async () => {
    const request = new PassThrough() as PassThrough & {
      setTimeout: (timeout: number, callback: () => void) => void;
      destroy: () => void;
    };
    request.setTimeout = vi.fn();
    request.destroy = vi.fn();
    const spy = vi.spyOn(https, "request").mockImplementation(((
      _url: URL,
      options: object,
      callback: (response: PassThrough) => void,
    ) => {
      request.end = () => {
        const response = new PassThrough() as PassThrough & {
          statusCode: number;
          headers: Record<string, string>;
        };
        response.statusCode = 200;
        response.headers = { "content-type": "text/html" };
        callback(response);
        response.end("<p>secure fixture</p>");
        return request;
      };
      expect(options).toMatchObject({ rejectUnauthorized: false });
      const pinnedLookup = (
        options as {
          lookup: (
            hostname: string,
            options: { all: boolean },
            callback: (error: null, address: string, family: number) => void,
          ) => void;
        }
      ).lookup;
      const lookupCallback = vi.fn();
      pinnedLookup("fixture.example", { all: false }, lookupCallback);
      expect(lookupCallback).toHaveBeenCalledWith(null, "8.8.8.8", 4);
      return request as never;
    }) as unknown as typeof https.request);
    await expect(
      fetchBadgePage("https://fixture.example/ok", {
        lookup: async () => [{ address: "8.8.8.8", family: 4 }],
        allowSelfSignedTestCertificate: true,
      }),
    ).resolves.toContain("secure fixture");
    expect(spy).toHaveBeenCalledOnce();
    spy.mockRestore();

    const missingStatusRequest = new PassThrough() as PassThrough & {
      setTimeout: (timeout: number, callback: () => void) => void;
      destroy: () => void;
    };
    missingStatusRequest.setTimeout = vi.fn();
    missingStatusRequest.destroy = vi.fn();
    const missingStatusSpy = vi.spyOn(https, "request").mockImplementation(((
      _url: URL,
      _options: object,
      callback: (response: PassThrough) => void,
    ) => {
      missingStatusRequest.end = () => {
        const response = new PassThrough() as PassThrough & {
          headers: Record<string, string>;
        };
        response.headers = { "content-type": "text/html" };
        callback(response);
        response.end("<p>missing status fixture</p>");
        return missingStatusRequest;
      };
      return missingStatusRequest as never;
    }) as unknown as typeof https.request);
    await expect(
      fetchBadgePage("https://fixture.example/missing-status", {
        lookup: async () => [{ address: "8.8.8.8", family: 4 }],
      }),
    ).rejects.toThrow("http_status");
    missingStatusSpy.mockRestore();
  });

  it.each([
    ["redirect limit", "/redirect/3", { maxRedirects: 1 }, "redirect_limit"],
    ["missing redirect target", "/redirect-missing", {}, "redirect_limit"],
    ["size cap", "/large", { maxBytes: 16 }, "response_too_large"],
    ["timeout", "/slow", { timeoutMs: 10 }, "timeout"],
    ["HTTP failure", "/failure", {}, "http_status"],
    ["content type", "/json", {}, "not_html"],
    ["compressed response", "/compressed", {}, "compressed_response"],
  ])("fails safely on %s", async (_name, path, options, reason) => {
    await expect(
      fetchBadgePage(`${origin}${path}`, { ...localOptions, ...options }),
    ).rejects.toThrow(reason);
  });
});
