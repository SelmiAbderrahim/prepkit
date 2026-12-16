import { beforeEach, describe, expect, it, vi } from "vitest";

const resolveEntitlement = vi.hoisted(() => vi.fn());

import { RoadmapError, roadmapBySlug, setNodeComplete } from "./roadmaps";

beforeEach(() => {
  resolveEntitlement.mockReset().mockResolvedValue({
    tier: "free",
    currentPeriodEnd: null,
    cancelAtPeriodEnd: false,
  });
});

describe("roadmap service defensive contracts", () => {
  it("rejects a projected row set without a reachable root", async () => {
    let executeCall = 0;
    const db = {
      select: () => ({
        from: () => ({
          where: () => ({ limit: async () => [{ id: "roadmap-1" }] }),
        }),
      }),
      execute: async () =>
        executeCall++ === 0
          ? [
              {
                id: "child-1",
                parentId: "missing-parent",
                title: "Detached child",
                position: 0,
                directAnswer: "Synthetic defensive fixture.",
              },
            ]
          : [],
    };
    await expect(
      roadmapBySlug(db as never, "defensive-roadmap"),
    ).rejects.toEqual(new RoadmapError("NOT_FOUND"));
  });

  it("surfaces an optimistic conflict when a matching update returns no row", async () => {
    let selectCall = 0;
    let executeCall = 0;
    const tx = {
      execute: async () => (executeCall++ === 0 ? [] : []),
      select: () => {
        selectCall += 1;
        if (selectCall === 1) {
          return {
            from: () => ({
              innerJoin: () => ({
                where: async () => [{ id: "node-1", step: true }],
              }),
            }),
          };
        }
        return {
          from: () => ({
            where: () => ({
              for: async () => [
                { version: 1, completedNodeIds: [], roadmapId: "roadmap-1" },
              ],
            }),
          }),
        };
      },
      update: () => ({
        set: () => ({ where: () => ({ returning: async () => [] }) }),
      }),
    };
    const db = {
      transaction: async (work: (value: typeof tx) => Promise<unknown>) =>
        work(tx),
    };
    await expect(
      setNodeComplete(db as never, "member-1", {
        roadmapId: "roadmap-1",
        nodeId: "node-1",
        completed: true,
        expectedVersion: 1,
        requestId: "defensive-conflict",
      }),
    ).rejects.toEqual(new RoadmapError("CONFLICT"));
  });
});
