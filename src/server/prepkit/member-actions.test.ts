import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { MemberActionError, setUpvote } from "./member-actions";

function database({
  listing,
  changed = [],
  updated = [],
}: {
  listing: { id: string; upvotes: number } | undefined;
  changed?: { listingId: string }[];
  updated?: { upvotes: number }[];
}) {
  const tx = {
    select: vi.fn(() => ({
      from: vi.fn(() => ({
        where: vi.fn(() => ({
          for: vi.fn(async () => (listing ? [listing] : [])),
        })),
      })),
    })),
    insert: vi.fn(() => ({
      values: vi.fn(() => ({
        onConflictDoNothing: vi.fn(() => ({
          returning: vi.fn(async () => changed),
        })),
      })),
    })),
    delete: vi.fn(() => ({
      where: vi.fn(() => ({ returning: vi.fn(async () => changed) })),
    })),
    update: vi.fn(() => ({
      set: vi.fn(() => ({
        where: vi.fn(() => ({ returning: vi.fn(async () => updated) })),
      })),
    })),
  };
  return {
    transaction: vi.fn((callback: (value: typeof tx) => unknown) =>
      callback(tx),
    ),
  };
}

describe("member action defensive transaction branches", () => {
  it("fails closed when the approved listing disappears under its lock", async () => {
    await expect(
      setUpvote(database({ listing: undefined }) as never, "member", {
        listingId: "34000000-0000-4000-8000-000000000001",
        upvoted: true,
      }),
    ).rejects.toEqual(new MemberActionError("NOT_FOUND"));
  });

  it("falls back to the locked counter if an update unexpectedly returns no row", async () => {
    await expect(
      setUpvote(
        database({
          listing: {
            id: "34000000-0000-4000-8000-000000000001",
            upvotes: 7,
          },
          changed: [{ listingId: "34000000-0000-4000-8000-000000000001" }],
          updated: [],
        }) as never,
        "member",
        {
          listingId: "34000000-0000-4000-8000-000000000001",
          upvoted: true,
        },
      ),
    ).resolves.toEqual({ upvoted: true, upvotes: 7 });
  });
});
