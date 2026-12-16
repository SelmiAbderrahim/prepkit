import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Content-depth program (2026-12-10): `publishedGuideHubs` feeds the home
 * page's guide row and the header's Guides menu. It must report the same
 * page counts the hubs render and leave out every empty (noindex) hub.
 */
const mocks = vi.hoisted(() => ({
  index: vi.fn(),
  roadmaps: vi.fn(),
}));

vi.mock("next/cache", () => ({
  unstable_cache: (reader: unknown) => reader,
}));
vi.mock("@/server/db/client", () => ({ db: {} }));
vi.mock("@/server/prepkit/listing-search", () => ({
  searchListings: vi.fn(),
}));
vi.mock("@/server/prepkit/directory-pages", () => ({
  DIRECTORY_CACHE_TAG: "prepkit:directory",
  directoryIndex: mocks.index,
}));
vi.mock("@/server/prepkit/roadmap-pages", () => ({
  readRoadmapIndex: mocks.roadmaps,
}));

import { publishedGuideHubs } from "./landing";

beforeEach(() => {
  vi.clearAllMocks();
});

describe("publishedGuideHubs", () => {
  it("counts published pages per family in hub order and drops empty hubs", async () => {
    mocks.index.mockResolvedValue([
      { family: "topic", slug: "graphs" },
      { family: "best", slug: "system-design" },
      { family: "best", slug: "algorithms" },
      { family: "role", slug: "backend-engineer" },
    ]);
    // The role hub is the roadmap index, which also lists roadmaps that no
    // role page embeds.
    mocks.roadmaps.mockResolvedValue({ items: [{}, {}, {}] });
    expect(await publishedGuideHubs()).toEqual([
      { family: "best", pages: 2 },
      { family: "role", pages: 3 },
      { family: "topic", pages: 1 },
    ]);
  });

  it("returns nothing when no hub has a published page", async () => {
    mocks.index.mockResolvedValue([]);
    mocks.roadmaps.mockResolvedValue({ items: [] });
    expect(await publishedGuideHubs()).toEqual([]);
  });

  it("surfaces a failed read so callers can hide their links", async () => {
    mocks.index.mockRejectedValue(new Error("database offline"));
    mocks.roadmaps.mockResolvedValue({ items: [] });
    await expect(publishedGuideHubs()).rejects.toThrow("database offline");
  });
});
