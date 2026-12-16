// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  selections: [] as unknown[][],
  directory: null as unknown,
  roadmap: null as unknown,
  questionDetailReads: 0,
}));

vi.mock("@/server/db/client", () => ({
  db: {
    select: () => ({
      from: () => ({
        where: () => ({
          limit: async () => mocks.selections.shift() ?? [],
        }),
      }),
    }),
  },
}));
vi.mock("@/server/prepkit/directory-pages", () => ({
  readDirectoryPage: async () => mocks.directory,
  readRoadmapFallback: async () => mocks.roadmap,
}));
// Prompt 64 P0-1: the full detail read (related questions plus every
// directory page) is too slow for a middleware gate; it must not be used.
vi.mock("@/server/prepkit/detail-pages", () => ({
  readQuestionDetail: async () => {
    mocks.questionDetailReads += 1;
    return null;
  },
}));

import { GET } from "./route";

const request = (query: string) =>
  GET(new Request(`http://localhost/api/prepkit/seo-status?${query}`));

describe("private SEO status resolver", () => {
  beforeEach(() => {
    mocks.selections = [];
    mocks.directory = null;
    mocks.roadmap = null;
    mocks.questionDetailReads = 0;
  });

  it("keeps an approved roadmap without a role page reachable (prompt 61)", async () => {
    await expect(
      (await request("family=roadmaps&slug=grind-75")).json(),
    ).resolves.toEqual({ missing: true });
    mocks.roadmap = { id: "roadmap" };
    await expect(
      (await request("family=roadmaps&slug=grind-75")).json(),
    ).resolves.toEqual({});
    // Only the role family falls back to the roadmap aggregate.
    await expect(
      (await request("family=topics&slug=grind-75")).json(),
    ).resolves.toEqual({ missing: true });
  });

  it.each([
    "",
    "family=__proto__&slug=value",
    "family=listings&slug=UPPER",
    `family=listings&slug=${"a".repeat(81)}`,
  ])("fails closed for invalid input %s", async (query) => {
    const response = await request(query);
    expect(await response.json()).toEqual({ missing: true });
    expect(response.headers.get("x-robots-tag")).toBe("noindex");
    expect(mocks.selections).toEqual([]);
  });

  it("resolves a slug chain and returns only the final public slug", async () => {
    mocks.selections = [[{ to: "new-slug" }], [], [{ status: "approved" }]];
    await expect(
      (await request("family=listings&slug=old-slug")).json(),
    ).resolves.toEqual({ slug: "new-slug" });
  });

  it.each([
    ["retired", { gone: true }],
    ["pending", { missing: true }],
  ] as const)(
    "maps a %s listing to its terminal state",
    async (status, body) => {
      mocks.selections = [[], [{ status }]];
      await expect(
        (await request("family=listings&slug=terminal-listing")).json(),
      ).resolves.toEqual(body);
    },
  );

  it("rejects redirect cycles instead of emitting a canonical chain", async () => {
    mocks.selections = [[{ to: "second" }], [{ to: "first" }]];
    await expect(
      (await request("family=listings&slug=first")).json(),
    ).resolves.toEqual({ missing: true });
  });

  it("checks programmatic and question publication through their owning readers", async () => {
    mocks.selections = [[]];
    mocks.directory = { slug: "arrays" };
    await expect(
      (await request("family=topics&slug=arrays")).json(),
    ).resolves.toEqual({});

    mocks.selections = [[], []];
    await expect(
      (await request("family=questions&slug=missing-question")).json(),
    ).resolves.toEqual({ missing: true });
  });

  it("answers a question page from one approved-slug lookup (prompt 64 P0-1)", async () => {
    // Slug redirect lookup, then the approved question row.
    mocks.selections = [[], [{ id: "question-id" }]];
    await expect(
      (await request("family=questions&slug=invert-binary-tree")).json(),
    ).resolves.toEqual({});
    expect(mocks.selections).toEqual([]);
    expect(mocks.questionDetailReads).toBe(0);
  });
});
