import { fetchRequestHandler } from "@trpc/server/adapters/fetch";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  roadmapBySlug: vi.fn(),
  roadmapIndex: vi.fn(),
  searchRoadmaps: vi.fn(),
  setFavorite: vi.fn(),
  listFavorites: vi.fn(),
  setNodeComplete: vi.fn(),
  readProgress: vi.fn(),
  mergeGuestState: vi.fn(),
  favoriteState: vi.fn(),
}));

vi.mock("@/server/prepkit/roadmaps", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/server/prepkit/roadmaps")>();
  return { ...actual, ...mocks };
});
vi.mock("@/server/prepkit/member-actions", () => ({
  favoriteState: mocks.favoriteState,
}));

import { type ErrorKey, translateError } from "@/lib/i18n/errors";
import { RoadmapError } from "@/server/prepkit/roadmaps";
import type { Context } from "../context";
import { roadmapsRouter } from "./roadmaps";

const USER_ID = "18000000-0000-4000-8000-000000000001";
const TARGET_ID = "18000000-0000-4000-8000-000000000002";

function context(locale: "en" | "ar" = "en", authenticated = true): Context {
  return {
    db: {} as Context["db"],
    session: authenticated
      ? ({
          user: { id: USER_ID },
          session: { expiresAt: new Date("2099-01-01T00:00:00.000Z") },
        } as Context["session"])
      : null,
    locale,
    t: (key: ErrorKey) => translateError(key, locale),
    ip: "203.0.113.18",
  };
}

beforeEach(() => {
  for (const mock of Object.values(mocks)) mock.mockReset();
  mocks.roadmapBySlug.mockResolvedValue({ slug: "backend-path" });
  mocks.roadmapIndex.mockResolvedValue([]);
  mocks.searchRoadmaps.mockResolvedValue({ items: [], total: 0 });
  mocks.setFavorite.mockResolvedValue({ favorite: true });
  mocks.listFavorites.mockResolvedValue({ items: [], nextCursor: null });
  mocks.setNodeComplete.mockResolvedValue({ version: 1 });
  mocks.readProgress.mockResolvedValue([]);
  mocks.mergeGuestState.mockResolvedValue({
    favoritesAccepted: 1,
    progressNodesAdded: 1,
    limit: null,
  });
  mocks.favoriteState.mockResolvedValue({ favorite: true });
});

describe("roadmap router contract", () => {
  it("delegates public defaults and bounded role/topic indexes", async () => {
    const caller = roadmapsRouter.createCaller(context("en", false));
    await expect(
      caller.bySlug({ slug: "backend-path" }),
    ).resolves.toMatchObject({
      slug: "backend-path",
    });
    await caller.index({ roleId: "backend-engineer", topicId: "algorithms" });
    expect(mocks.roadmapIndex).toHaveBeenCalledWith(expect.anything(), {
      roleId: "backend-engineer",
      topicId: "algorithms",
      limit: 50,
    });
    await caller.index(undefined as never);
    expect(mocks.roadmapIndex).toHaveBeenLastCalledWith(expect.anything(), {
      limit: 50,
    });
  });

  it("serves the public roadmap entity-kind search with bounded input (prompt 61)", async () => {
    const caller = roadmapsRouter.createCaller(context("en", false));
    await caller.search(undefined as never);
    expect(mocks.searchRoadmaps).toHaveBeenLastCalledWith(expect.anything(), {
      query: "",
      limit: 100,
    });
    await caller.search({
      query: "  data roadmap ",
      roleId: "data-engineer",
      topicId: "databases",
      limit: 3,
    });
    expect(mocks.searchRoadmaps).toHaveBeenLastCalledWith(expect.anything(), {
      query: "data roadmap",
      roleId: "data-engineer",
      topicId: "databases",
      limit: 3,
    });
    for (const input of [
      { query: "x".repeat(161) },
      { limit: 101 },
      { query: "", kind: "listing" },
      { roleId: "" },
    ])
      await expect(caller.search(input as never)).rejects.toMatchObject({
        code: "BAD_REQUEST",
      });
  });

  it("scopes every member operation to the authenticated user", async () => {
    const caller = roadmapsRouter.createCaller(context());
    await caller.toggleFavorite({
      targetType: "roadmap",
      targetId: TARGET_ID,
      favorite: true,
    });
    await expect(
      caller.favoriteState({ targetType: "roadmap", targetId: TARGET_ID }),
    ).resolves.toEqual({ favorite: true });
    await caller.favorites({ targetType: "roadmap" });
    await caller.progress({ roadmapId: TARGET_ID });
    await caller.progress({});
    await caller.progress(undefined as never);
    await caller.setNodeComplete({
      roadmapId: TARGET_ID,
      nodeId: USER_ID,
      completed: true,
      expectedVersion: 0,
      requestId: "request-0001",
    });
    const merged = await caller.mergeGuestState({
      requestId: "request-0002",
      state: {
        version: 1,
        favorites: [{ targetType: "roadmap", targetId: TARGET_ID }],
        progress: [{ roadmapId: TARGET_ID, completedNodeIds: [USER_ID] }],
      },
    });
    expect(merged.message).toBe(translateError("guestMergeComplete", "en"));
    expect(mocks.setFavorite).toHaveBeenCalledWith(
      expect.anything(),
      USER_ID,
      expect.anything(),
    );
    expect(mocks.favoriteState).toHaveBeenCalledWith(
      expect.anything(),
      USER_ID,
      { targetType: "roadmap", targetId: TARGET_ID },
    );
    expect(mocks.listFavorites).toHaveBeenCalledWith(
      expect.anything(),
      USER_ID,
      expect.anything(),
    );
    expect(mocks.readProgress).toHaveBeenCalledWith(
      expect.anything(),
      USER_ID,
      TARGET_ID,
    );
    expect(mocks.readProgress).toHaveBeenLastCalledWith(
      expect.anything(),
      USER_ID,
      undefined,
    );
    expect(mocks.setNodeComplete).toHaveBeenCalledWith(
      expect.anything(),
      USER_ID,
      expect.anything(),
    );
    expect(mocks.mergeGuestState).toHaveBeenCalledWith(
      expect.anything(),
      USER_ID,
      expect.anything(),
      "request-0002",
    );
  });

  it("rejects anonymous and malformed favorite, cursor, progress, merge, and index inputs", async () => {
    await expect(
      roadmapsRouter.createCaller(context("en", false)).progress({}),
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    const caller = roadmapsRouter.createCaller(context("ar"));
    for (const call of [
      () => caller.index({ limit: 101 }),
      () => caller.bySlug({ slug: "" }),
      () =>
        caller.toggleFavorite({
          targetType: "article" as never,
          targetId: TARGET_ID,
          favorite: true,
        }),
      () =>
        caller.favoriteState({
          targetType: "roadmap",
          targetId: "bad",
        }),
      () =>
        caller.favorites({
          targetType: "roadmap",
          cursor: { createdAt: "bad", targetId: TARGET_ID },
        }),
      () =>
        caller.setNodeComplete({
          roadmapId: TARGET_ID,
          nodeId: USER_ID,
          completed: true,
          expectedVersion: -1,
          requestId: "short",
        }),
      () =>
        caller.mergeGuestState({
          requestId: "request-0003",
          state: { version: 2 as never, favorites: [], progress: [] },
        }),
    ]) {
      await expect(call()).rejects.toMatchObject({
        code: "BAD_REQUEST",
        message: translateError("roadmapValidation", "ar"),
      });
    }
  });

  it.each([
    ["BAD_REQUEST", "roadmapValidation"],
    ["NOT_FOUND", "roadmapNotFound"],
    ["CONFLICT", "roadmapConflict"],
  ] as const)("localizes %s service errors", async (code, key) => {
    mocks.roadmapBySlug.mockRejectedValue(new RoadmapError(code));
    await expect(
      roadmapsRouter
        .createCaller(context("ar", false))
        .bySlug({ slug: "missing" }),
    ).rejects.toMatchObject({ code, message: translateError(key, "ar") });
  });

  it("masks unexpected service failures", async () => {
    mocks.roadmapIndex.mockRejectedValue(new Error("private database detail"));
    const response = await fetchRequestHandler({
      endpoint: "/api/test-trpc",
      req: new Request(
        `http://localhost/api/test-trpc/index?input=${encodeURIComponent(JSON.stringify({}))}`,
      ),
      router: roadmapsRouter,
      createContext: async () => context("ar", false),
    });
    const body = await response.json();
    expect(response.status).toBe(500);
    expect(body.error.message).not.toContain("private database detail");
  });
});
