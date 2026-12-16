import { afterEach, describe, expect, it, vi } from "vitest";

import {
  GUEST_STATE_EVENT,
  emptyGuestState,
  guestCompletedNodes,
  guestItemCount,
  guestMergeRequestId,
  isGuestFavorite,
  isGuestState,
  readGuestState,
  withGuestFavorite,
  withGuestNode,
  writeGuestState,
} from "./guest-state";
import {
  GUEST_STATE_MAX_FAVORITES,
  GUEST_STATE_MAX_NODES,
  GUEST_STATE_MAX_ROADMAPS,
  GUEST_STATE_STORAGE_KEY,
} from "./roadmap-constants";

const A = "34000000-0000-4000-8000-000000000001";
const B = "34000000-0000-4000-8000-000000000002";
const C = "34000000-0000-4000-8000-000000000003";

function storage(raw: string | null = null) {
  let value = raw;
  return {
    getItem: vi.fn(() => value),
    setItem: vi.fn((_key: string, next: string) => {
      value = next;
    }),
    removeItem: vi.fn(() => {
      value = null;
    }),
  };
}

afterEach(() => vi.unstubAllGlobals());

describe("guest favorites and progress storage", () => {
  it("strictly accepts only bounded version-one payloads", () => {
    const valid = {
      version: 1,
      favorites: [{ targetType: "listing", targetId: A }],
      progress: [{ roadmapId: B, completedNodeIds: [C] }],
    };
    expect(isGuestState(valid)).toBe(true);
    for (const invalid of [
      null,
      [],
      { ...valid, extra: true },
      { ...valid, version: 2 },
      { ...valid, favorites: "bad" },
      { ...valid, progress: "bad" },
      { ...valid, favorites: [{ targetType: "bad", targetId: A }] },
      { ...valid, favorites: [{ targetType: "listing", targetId: "bad" }] },
      { ...valid, favorites: [{ ...valid.favorites[0], extra: true }] },
      { ...valid, progress: [{ roadmapId: "bad", completedNodeIds: [] }] },
      { ...valid, progress: [{ roadmapId: B, completedNodeIds: "bad" }] },
      { ...valid, progress: [{ roadmapId: B, completedNodeIds: ["bad"] }] },
      {
        ...valid,
        progress: [{ roadmapId: B, completedNodeIds: [], extra: 1 }],
      },
      {
        ...valid,
        favorites: Array.from(
          { length: GUEST_STATE_MAX_FAVORITES + 1 },
          () => ({
            targetType: "listing",
            targetId: A,
          }),
        ),
      },
      {
        ...valid,
        progress: Array.from({ length: GUEST_STATE_MAX_ROADMAPS + 1 }, () => ({
          roadmapId: B,
          completedNodeIds: [],
        })),
      },
      {
        ...valid,
        progress: [
          {
            roadmapId: B,
            completedNodeIds: Array.from(
              { length: GUEST_STATE_MAX_NODES + 1 },
              () => C,
            ),
          },
        ],
      },
    ])
      expect(isGuestState(invalid)).toBe(false);
  });

  it("reads empty, corrupt, legacy, future and blocked storage safely", () => {
    expect(readGuestState(null)).toEqual({ kind: "unavailable" });
    expect(readGuestState(storage())).toEqual({
      kind: "ready",
      state: emptyGuestState(),
    });
    expect(readGuestState(storage("{"))).toEqual({
      kind: "ready",
      state: emptyGuestState(),
    });
    expect(
      readGuestState(storage(JSON.stringify({ favorites: [], progress: [] }))),
    ).toEqual({ kind: "ready", state: emptyGuestState() });
    expect(readGuestState(storage(JSON.stringify({})))).toEqual({
      kind: "ready",
      state: emptyGuestState(),
    });
    expect(readGuestState(storage(JSON.stringify({ favorites: [] })))).toEqual({
      kind: "ready",
      state: emptyGuestState(),
    });
    expect(readGuestState(storage(JSON.stringify({ version: 2 })))).toEqual({
      kind: "unsupported",
    });
    expect(readGuestState(storage(JSON.stringify({ version: 1 })))).toEqual({
      kind: "ready",
      state: emptyGuestState(),
    });
    expect(
      readGuestState({
        getItem: () => {
          throw new Error("blocked");
        },
        setItem: vi.fn(),
        removeItem: vi.fn(),
      }),
    ).toEqual({ kind: "unavailable" });
  });

  it("resolves implicit browser storage and fails closed without or behind a blocked window", () => {
    window.localStorage.clear();
    expect(readGuestState()).toEqual({
      kind: "ready",
      state: emptyGuestState(),
    });
    vi.stubGlobal("window", undefined);
    expect(readGuestState()).toEqual({ kind: "unavailable" });
    vi.stubGlobal("window", {
      get localStorage() {
        throw new Error("blocked");
      },
    });
    expect(readGuestState()).toEqual({ kind: "unavailable" });
  });

  it("writes, removes, rejects and reports storage failures", () => {
    const target = storage();
    const dispatch = vi.fn();
    vi.stubGlobal("window", { dispatchEvent: dispatch });
    const state = withGuestFavorite(emptyGuestState(), "listing", A, true);
    expect(writeGuestState(state, target)).toBe(true);
    expect(target.setItem).toHaveBeenCalledWith(
      GUEST_STATE_STORAGE_KEY,
      JSON.stringify(state),
    );
    expect(dispatch.mock.calls[0]?.[0]).toBeInstanceOf(Event);
    expect((dispatch.mock.calls[0]?.[0] as Event).type).toBe(GUEST_STATE_EVENT);
    expect(writeGuestState(emptyGuestState(), target)).toBe(true);
    expect(target.removeItem).toHaveBeenCalledWith(GUEST_STATE_STORAGE_KEY);
    expect(writeGuestState({ version: 2 } as never, target)).toBe(false);
    expect(writeGuestState(state, null)).toBe(false);
    expect(
      writeGuestState(state, {
        getItem: vi.fn(),
        setItem: () => {
          throw new Error("quota");
        },
        removeItem: vi.fn(),
      }),
    ).toBe(false);
  });

  it("adds and removes favorites and nodes without duplicates", () => {
    let state = emptyGuestState();
    state = withGuestFavorite(state, "listing", A, true);
    state = withGuestFavorite(state, "listing", A, true);
    expect(isGuestFavorite(state, "listing", A)).toBe(true);
    expect(state.favorites).toHaveLength(1);
    state = withGuestFavorite(state, "listing", A, false);
    expect(isGuestFavorite(state, "listing", A)).toBe(false);

    state = withGuestNode(state, B, C, true);
    state = withGuestNode(state, B, A, true);
    expect(guestCompletedNodes(state, B)).toEqual([A, C]);
    expect(guestCompletedNodes(state, A)).toEqual([]);
    expect(guestItemCount(state)).toBe(2);
    state = withGuestNode(state, B, C, false);
    state = withGuestNode(state, B, A, false);
    expect(state.progress).toEqual([]);
  });

  it("derives a stable order-independent merge id that changes with content", () => {
    const first = {
      version: 1 as const,
      favorites: [
        { targetType: "question" as const, targetId: B },
        { targetType: "listing" as const, targetId: A },
      ],
      progress: [{ roadmapId: C, completedNodeIds: [B, A] }],
    };
    const reordered = {
      ...first,
      favorites: [...first.favorites].reverse(),
      progress: [{ roadmapId: C, completedNodeIds: [A, B] }],
    };
    expect(guestMergeRequestId(first)).toBe(guestMergeRequestId(reordered));
    expect(guestMergeRequestId(first)).not.toBe(
      guestMergeRequestId(withGuestNode(first, C, C, true)),
    );
  });
});
