import { describe, expect, it } from "vitest";

import {
  FAVORITE_TARGET_TYPES,
  GUEST_STATE_SCHEMA_VERSION,
  GUEST_STATE_STORAGE_KEY,
  ROADMAP_INDEX_LIMIT,
  guestState,
} from "./roadmaps";

const ids = Array.from(
  { length: 503 },
  (_, index) => `18000000-0000-4000-8000-${index.toString().padStart(12, "0")}`,
);

describe("roadmap guest-state and favorite contracts", () => {
  it("pins the browser key, schema version, index bound, and all polymorphic targets", () => {
    expect(GUEST_STATE_STORAGE_KEY).toBe("prepkit:guest-state");
    expect(GUEST_STATE_SCHEMA_VERSION).toBe(1);
    expect(ROADMAP_INDEX_LIMIT).toBe(100);
    expect(FAVORITE_TARGET_TYPES).toEqual([
      "listing",
      "company",
      "question",
      "roadmap",
    ]);
  });

  it.each(FAVORITE_TARGET_TYPES)(
    "accepts a strict %s favorite",
    (targetType) => {
      expect(
        guestState.parse({
          version: 1,
          favorites: [{ targetType, targetId: ids[0] }],
          progress: [],
        }),
      ).toMatchObject({ version: 1, favorites: [{ targetType }] });
    },
  );

  it.each([
    ["legacy payload without version", { favorites: [], progress: [] }],
    ["future schema version", { version: 2, favorites: [], progress: [] }],
    [
      "unknown favorite type",
      {
        version: 1,
        favorites: [{ targetType: "article", targetId: ids[0] }],
        progress: [],
      },
    ],
    [
      "invalid target id",
      {
        version: 1,
        favorites: [{ targetType: "roadmap", targetId: "not-a-uuid" }],
        progress: [],
      },
    ],
    [
      "unknown top-level key",
      { version: 1, favorites: [], progress: [], migrated: true },
    ],
    [
      "unknown nested key",
      {
        version: 1,
        favorites: [{ targetType: "roadmap", targetId: ids[0], title: "no" }],
        progress: [],
      },
    ],
    [
      "invalid roadmap id",
      {
        version: 1,
        favorites: [],
        progress: [{ roadmapId: "bad", completedNodeIds: [] }],
      },
    ],
  ])("rejects %s so migration fails closed", (_name, payload) => {
    expect(guestState.safeParse(payload).success).toBe(false);
  });

  it("accepts duplicate entries for idempotent union at the service boundary", () => {
    const item = { targetType: "roadmap" as const, targetId: ids[0]! };
    const progress = {
      roadmapId: ids[1]!,
      completedNodeIds: [ids[2]!, ids[2]!],
    };
    expect(
      guestState.parse({
        version: 1,
        favorites: [item, item],
        progress: [progress, progress],
      }),
    ).toEqual({
      version: 1,
      favorites: [item, item],
      progress: [progress, progress],
    });
  });

  it("enforces deterministic payload bounds", () => {
    expect(
      guestState.safeParse({
        version: 1,
        favorites: ids.slice(0, 501).map((targetId) => ({
          targetType: "roadmap",
          targetId,
        })),
        progress: [],
      }).success,
    ).toBe(false);
    expect(
      guestState.safeParse({
        version: 1,
        favorites: [],
        progress: ids.slice(0, 101).map((roadmapId) => ({
          roadmapId,
          completedNodeIds: [],
        })),
      }).success,
    ).toBe(false);
    expect(
      guestState.safeParse({
        version: 1,
        favorites: [],
        progress: [{ roadmapId: ids[0], completedNodeIds: ids.slice(1, 502) }],
      }).success,
    ).toBe(false);
  });
});
