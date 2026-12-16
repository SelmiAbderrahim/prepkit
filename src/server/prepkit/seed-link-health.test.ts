/** @vitest-environment node */
import { EventEmitter } from "node:events";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const controls = vi.hoisted(() => ({
  statuses: [] as number[],
  requests: 0,
  destroyedResponses: 0,
  methods: [] as string[],
}));

vi.mock("node:dns/promises", () => ({
  lookup: vi.fn(async () => [{ address: "93.184.216.34", family: 4 }]),
}));

vi.mock("node:https", () => ({
  default: {
    request: vi.fn(
      (
        _url: URL,
        options: { method?: string },
        callback: (response: {
          statusCode: number;
          destroy: () => void;
        }) => void,
      ) => {
        controls.requests++;
        controls.methods.push(options.method ?? "");
        const emitter = new EventEmitter() as EventEmitter & {
          setTimeout: (ms: number, fn: () => void) => void;
          end: () => void;
          destroy: (error?: Error) => void;
        };
        emitter.setTimeout = () => {};
        emitter.destroy = (error?: Error) => {
          if (error) emitter.emit("error", error);
        };
        emitter.end = () => {
          callback({
            statusCode: controls.statuses.shift() ?? 200,
            destroy: () => {
              controls.destroyedResponses++;
            },
          });
        };
        return emitter;
      },
    ),
  },
}));

import { lookup } from "node:dns/promises";
import https from "node:https";

import {
  LINK_CHECK_DEADLINE_MS,
  checkLink,
  checkRepositoryLink,
  linkHealth,
} from "../../../scripts/prepkit-seed/link-health";

const now = new Date("2026-09-26T12:00:00.000Z");
const decisions = [
  {
    host: "example.com",
    decision: "facts-only" as const,
    robotsUrl: "https://example.com/robots.txt",
    termsUrl: "https://example.com/terms",
    checkedAt: "2026-09-20T00:00:00.000Z",
    evidence: "Synthetic recorded-fixture policy evidence.",
    approvedPaths: ["/resources"],
    pageCap: 2,
    delayMs: 1000,
  },
];

beforeEach(() => {
  vi.spyOn(globalThis, "setTimeout").mockImplementation(((
    callback: () => void,
  ) => {
    callback();
    return 0;
  }) as typeof setTimeout);
  controls.statuses = [];
  controls.requests = 0;
  controls.destroyedResponses = 0;
  controls.methods = [];
});

afterEach(() => vi.restoreAllMocks());

describe("prompt 21 link health", () => {
  it.each([
    [200, "healthy", false],
    [301, "moved", true],
    [404, "broken", true],
    [410, "broken", true],
    [429, "unverified", true],
  ] as const)(
    "classifies HTTP %s as %s and preserves a moderator-review flag",
    async (status, expected, reviewRequired) => {
      controls.statuses.push(status);
      await expect(
        checkLink("https://example.com/resources/a", decisions, now),
      ).resolves.toMatchObject({
        status: expected,
        httpStatus: status,
        reviewRequired,
      });
    },
  );

  it("does not contact excluded, stale, path-disallowed, or LINK-ONLY URLs", async () => {
    for (const url of [
      "https://example.com/private/a",
      "https://roadmap.sh/backend",
      "https://neetcode.io/practice",
    ]) {
      await expect(checkLink(url, decisions, now)).resolves.toMatchObject({
        status: "unverified",
        reviewRequired: true,
      });
    }
    expect(controls.requests).toBe(0);
  });

  it("honors per-domain limits, checks oldest first, records flags, and never deletes", async () => {
    controls.statuses.push(301, 404);
    const inserted: unknown[] = [];
    const db = {
      select: () => ({
        from: () => ({
          groupBy: async () => [
            {
              url: "https://example.com/resources/newest",
              checkedAt: "2026-09-26T11:00:00.000Z",
            },
          ],
        }),
      }),
      insert: () => ({
        values: (value: unknown) => ({
          onConflictDoNothing: async () => {
            inserted.push(value);
          },
        }),
      }),
    };
    const promise = linkHealth(
      db as never,
      [
        "https://example.com/resources/newest",
        "https://example.com/resources/a",
        "https://example.com/resources/b",
        "https://example.com/resources/c",
        "https://openai.com/a",
      ],
      decisions,
      now,
    );
    const results = await promise;

    expect(controls.requests).toBe(2);
    expect(results.map((result) => result.url)).toEqual([
      "https://example.com/resources/a",
      "https://example.com/resources/b",
      "https://openai.com/a",
    ]);
    expect(results.map((result) => result.status)).toEqual([
      "moved",
      "broken",
      "unverified",
    ]);
    expect(inserted).toEqual(results);
    expect(db).not.toHaveProperty("delete");
  });

  // Prompt 58: PK55-011 gave each link one wall-clock deadline covering DNS,
  // connect and headers, but prompts 56 and 57 left it without a test.
  it("PK55-011 bounds a stalled DNS lookup with the link deadline and sends nothing", async () => {
    const timeout = vi.spyOn(AbortSignal, "timeout").mockImplementation(() => {
      const controller = new AbortController();
      queueMicrotask(() => controller.abort());
      return controller.signal;
    });
    vi.mocked(lookup).mockImplementationOnce(
      () => new Promise<never>(() => {}) as never,
    );

    await expect(
      checkLink("https://example.com/resources/stalled", decisions, now),
    ).resolves.toMatchObject({
      status: "unverified",
      httpStatus: null,
      reviewRequired: true,
    });
    expect(LINK_CHECK_DEADLINE_MS).toBe(10_000);
    expect(timeout).toHaveBeenCalledWith(LINK_CHECK_DEADLINE_MS);
    expect(controls.requests).toBe(0);
  });

  it.each(["127.0.0.1", "10.0.0.7", "169.254.169.254", "192.168.1.10"])(
    "PK55-011 refuses a host that resolves to %s",
    async (address) => {
      vi.mocked(lookup).mockResolvedValueOnce([
        { address, family: 4 },
      ] as never);
      await expect(
        checkLink("https://example.com/resources/internal", decisions, now),
      ).resolves.toMatchObject({ status: "unverified", reviewRequired: true });
      expect(controls.requests).toBe(0);
    },
  );

  it("PK55-011 passes the deadline to the request and pins the vetted address", async () => {
    const signal = new AbortController().signal;
    vi.spyOn(AbortSignal, "timeout").mockReturnValue(signal);
    controls.statuses.push(200);
    await checkLink("https://example.com/resources/pinned", decisions, now);

    const options = vi.mocked(https.request).mock.calls.at(-1)?.[1] as {
      method: string;
      agent: boolean;
      signal: AbortSignal;
      servername: string;
      lookup: (
        host: string,
        options: unknown,
        callback: (error: null, address: string, family: number) => void,
      ) => void;
    };
    expect(options).toMatchObject({
      method: "HEAD",
      agent: false,
      servername: "example.com",
    });
    expect(options.signal).toBe(signal);
    const pinned = vi.fn();
    options.lookup("attacker-controlled.example", {}, pinned);
    expect(pinned).toHaveBeenCalledWith(null, "93.184.216.34", 4);
  });
});

describe("repository catalog link checks", () => {
  it("checks cleared repositories with HEAD, pins DNS and does not follow redirects", async () => {
    controls.statuses.push(302);
    await expect(
      checkRepositoryLink(
        "https://example.com/discovery",
        "engineering-playbook",
        now,
      ),
    ).resolves.toMatchObject({
      status: "moved",
      httpStatus: 302,
      reviewRequired: true,
    });
    expect(controls.requests).toBe(1);
    const request = vi.mocked(https.request).mock.calls.at(-1)?.[1] as {
      method: string;
      lookup: (
        host: string,
        options: unknown,
        cb: (...args: unknown[]) => void,
      ) => void;
    };
    expect(request.method).toBe("HEAD");
    const pinned = vi.fn();
    request.lookup("ignored", {}, pinned);
    expect(pinned).toHaveBeenCalledWith(null, "93.184.216.34", 4);
  });
  it("refuses a link-only repository, private DNS and permanent link-only destinations", async () => {
    await expect(
      checkRepositoryLink("https://example.com/discovery", "neetcode-io", now),
    ).rejects.toThrow("unapproved-repository");
    await expect(
      checkRepositoryLink(
        "https://roadmap.sh/backend",
        "engineering-playbook",
        now,
      ),
    ).resolves.toMatchObject({ status: "unverified" });
    vi.mocked(lookup).mockResolvedValueOnce([
      { address: "10.0.0.7", family: 4 },
    ] as never);
    await expect(
      checkRepositoryLink(
        "https://example.com/discovery",
        "engineering-playbook",
        now,
      ),
    ).resolves.toMatchObject({ status: "unverified" });
    expect(controls.requests).toBe(0);
  });
  it("checks outbound links from licensed list metadata without granting website ingestion rights", async () => {
    await expect(
      checkRepositoryLink(
        "https://example.com/book",
        "free-programming-books",
        now,
      ),
    ).resolves.toMatchObject({ status: "healthy", httpStatus: 200 });
    expect(controls.requests).toBe(1);
  });
  it("uses guarded GET and destroys the response before reading a body", async () => {
    controls.statuses.push(200);
    await expect(
      checkRepositoryLink(
        "https://example.com/question",
        "tech-interview-handbook",
        now,
        "GET",
      ),
    ).resolves.toMatchObject({ status: "healthy", httpStatus: 200 });
    expect(controls.methods).toEqual(["GET"]);
    expect(controls.destroyedResponses).toBe(1);
  });
  it("refuses unregistered sources and permanently link-only targets before networking", async () => {
    await expect(
      checkRepositoryLink("https://example.com/book", "unknown", now),
    ).rejects.toThrow();
    await expect(
      checkRepositoryLink(
        "https://neetcode.io/",
        "free-programming-books",
        now,
      ),
    ).resolves.toMatchObject({ status: "unverified" });
    expect(controls.requests).toBe(0);
  });
});
