import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";

const sendEmail = vi.hoisted(() => vi.fn());
vi.mock("@/server/email/pipeline", () => ({ sendEmail }));

import type { SubmissionProposal } from "@/lib/prepkit/submissions";
import {
  listings,
  memberPreferences,
  memberRoles,
  moderationEvents,
  submissions,
} from "@/server/db/schema";
import { ListingError } from "./listings";
import {
  SubmissionError,
  createSubmission,
  decideSubmission,
  moderationQueue,
} from "./submissions";

const input = {
  id: "24000000-0000-4000-8000-000000000011",
  actorId: "24000000-0000-4000-8000-000000000012",
  decision: "approved" as const,
  notes: null,
  idempotencyKey: "defensive-mapping-key",
  now: new Date("2026-09-26T08:00:00.000Z"),
};

describe("submission decision defensive error mapping", () => {
  it("returns an empty moderation evidence page without auxiliary reads", async () => {
    const select = vi.fn(() => ({
      from: () => ({
        where: () => ({
          orderBy: () => ({ limit: async () => [] }),
        }),
      }),
    }));
    await expect(
      moderationQueue({ select } as never, { limit: 10 }),
    ).resolves.toEqual({ items: [], nextCursor: null });
    expect(select).toHaveBeenCalledTimes(1);
  });

  it("composes duplicate hints and narrow member, guest, deleted, and anonymous evidence", async () => {
    const stamp = new Date("2026-09-26T08:00:00.000Z");
    const rows = [
      {
        id: "24000000-0000-4000-8000-000000000021",
        normalizedUrl: "https://example.invalid/member",
        submitterUserId: "24000000-0000-4000-8000-000000000031",
        submitterEmail: null,
        emailVerifiedAt: null,
        submitterDeletedAt: null,
        createdAt: stamp,
      },
      {
        id: "24000000-0000-4000-8000-000000000022",
        normalizedUrl: "https://example.invalid/guest",
        submitterUserId: null,
        submitterEmail: "guest@example.invalid",
        emailVerifiedAt: stamp,
        submitterDeletedAt: null,
        createdAt: stamp,
      },
      {
        id: "24000000-0000-4000-8000-000000000023",
        normalizedUrl: "https://example.invalid/deleted",
        submitterUserId: null,
        submitterEmail: "deleted@example.invalid",
        emailVerifiedAt: stamp,
        submitterDeletedAt: stamp,
        createdAt: stamp,
      },
      {
        id: "24000000-0000-4000-8000-000000000024",
        normalizedUrl: "https://example.invalid/anonymous",
        submitterUserId: null,
        submitterEmail: null,
        emailVerifiedAt: null,
        submitterDeletedAt: null,
        createdAt: stamp,
      },
    ];
    let read = 0;
    const select = vi.fn(() => {
      read += 1;
      if (read === 1)
        return {
          from: () => ({
            where: () => ({
              orderBy: () => ({ limit: async () => rows }),
            }),
          }),
        };
      if (read === 2)
        return {
          from: async () => [
            {
              id: "24000000-0000-4000-8000-000000000041",
              slug: "legacy-http",
              url: "http://legacy.example/resource",
            },
            {
              id: "24000000-0000-4000-8000-000000000042",
              slug: "member-match",
              url: "https://example.invalid/member",
            },
          ],
        };
      if (read === 3)
        return {
          from: () => ({
            where: () => ({
              orderBy: async () => [
                {
                  id: "24000000-0000-4000-8000-000000000043",
                  status: "pending",
                  normalizedUrl: "https://example.invalid/guest",
                },
              ],
            }),
          }),
        };
      if (read === 4) return { from: () => ({ where: async () => [] }) };
      if (read === 5)
        return {
          from: () => ({
            where: () => ({
              groupBy: async () => [
                {
                  userId: "24000000-0000-4000-8000-000000000031",
                  status: "approved",
                  count: 2,
                },
              ],
            }),
          }),
        };
      return {
        from: () => ({
          where: () => ({
            groupBy: async () => [
              {
                email: "guest@example.invalid",
                status: "rejected",
                count: 3,
              },
            ],
          }),
        }),
      };
    });

    const result = await moderationQueue({ select } as never, { limit: 10 });
    expect(result.nextCursor).toBeNull();
    expect(result.items[0]).toMatchObject({
      duplicateHints: [{ targetType: "listing", slug: "member-match" }],
      submitterContext: {
        kind: "member",
        emailVerified: false,
        history: { total: 2, approved: 2, rejected: 0 },
      },
    });
    expect(result.items[1]).toMatchObject({
      duplicateHints: [{ targetType: "submission", status: "pending" }],
      submitterContext: {
        kind: "guest",
        emailVerified: true,
        history: { total: 3, approved: 0, rejected: 3 },
      },
    });
    expect(result.items[2]?.submitterContext.kind).toBe("deleted");
    expect(result.items[3]?.submitterContext).toEqual({
      kind: "guest",
      emailVerified: false,
      emailVerifiedAt: null,
      history: { total: 0, approved: 0, rejected: 0 },
    });
    expect(JSON.stringify(result.items)).not.toMatch(/submitterEmail|UserId/);
  });

  it("avoids identity lookups for a nonempty anonymous queue page", async () => {
    const stamp = new Date("2026-09-26T08:00:00.000Z");
    let read = 0;
    const select = vi.fn(() => {
      read += 1;
      if (read === 1)
        return {
          from: () => ({
            where: () => ({
              orderBy: () => ({
                limit: async () => [
                  {
                    id: "24000000-0000-4000-8000-000000000025",
                    normalizedUrl: "https://example.invalid/anonymous-only",
                    submitterUserId: null,
                    submitterEmail: null,
                    emailVerifiedAt: null,
                    submitterDeletedAt: null,
                    createdAt: stamp,
                  },
                ],
              }),
            }),
          }),
        };
      if (read === 2)
        return {
          from: async () => [
            {
              id: "24000000-0000-4000-8000-000000000044",
              slug: "non-match",
              url: "https://example.invalid/different",
            },
          ],
        };
      return {
        from: () => ({ where: () => ({ orderBy: async () => [] }) }),
      };
    });
    await expect(
      moderationQueue({ select } as never, { limit: 10 }),
    ).resolves.toMatchObject({
      items: [
        {
          duplicateHints: [],
          submitterContext: { kind: "guest", emailVerified: false },
        },
      ],
    });
    expect(select).toHaveBeenCalledTimes(3);
  });

  it("ignores a legacy HTTP listing during dedupe and uses a default clock", async () => {
    const createdId = "24000000-0000-4000-8000-000000000013";
    const tx = {
      execute: vi.fn().mockResolvedValue([]),
      select: vi.fn(() => ({
        from: (table: unknown) =>
          table === listings
            ? Promise.resolve([
                {
                  id: "24000000-0000-4000-8000-000000000014",
                  slug: "legacy-http",
                  url: "http://legacy.example/resource",
                },
              ])
            : {
                where: () => ({ limit: async () => [] }),
              },
      })),
      insert: vi.fn((table: unknown) => ({
        values: () =>
          table === submissions
            ? { returning: async () => [{ id: createdId }] }
            : Promise.resolve(),
      })),
      update: vi.fn(() => ({ set: () => ({ where: async () => [] }) })),
    };
    const database = {
      transaction: (callback: (value: typeof tx) => unknown) => callback(tx),
    };
    const proposal: SubmissionProposal = {
      title: "Synthetic legacy dedupe fixture",
      description: "Synthetic original fixture for defensive branch coverage.",
      url: "https://8.8.8.8/new-resource",
      publisherName: "Synthetic Fixture Publisher",
      type: "resource",
      difficulty: "medium",
      priceModel: "free",
      priceMinor: null,
      currency: null,
      disclosure: null,
      categories: ["algorithms"],
      tags: ["arrays"],
      roles: ["software-engineer"],
      languages: ["typescript"],
      originalContentConfirmed: true,
    };
    await expect(
      createSubmission(database as never, {
        proposal,
        listingKind: "free_with_badge",
        locale: "en",
        member: { id: input.actorId, emailVerified: true },
      }),
    ).resolves.toMatchObject({ id: createdId, status: "pending" });
  });

  it("maps an empty submission INSERT to a conflict", async () => {
    const tx = {
      execute: vi.fn().mockResolvedValue([]),
      select: vi.fn(() => ({
        from: (table: unknown) =>
          table === listings
            ? Promise.resolve([])
            : { where: () => ({ limit: async () => [] }) },
      })),
      insert: vi.fn((table: unknown) => ({
        values: () =>
          table === submissions
            ? { returning: async () => [] }
            : Promise.resolve(),
      })),
    };
    const database = {
      transaction: (callback: (value: typeof tx) => unknown) => callback(tx),
    };
    await expect(
      createSubmission(database as never, {
        proposal: {
          title: "Synthetic empty insert",
          description: "Synthetic original fixture for conflict coverage.",
          url: "https://8.8.4.4/empty-insert",
          publisherName: "Synthetic Fixture Publisher",
          type: "resource",
          difficulty: "medium",
          priceModel: "free",
          priceMinor: null,
          currency: null,
          disclosure: null,
          categories: [],
          tags: [],
          roles: [],
          languages: [],
          originalContentConfirmed: true,
        },
        listingKind: "free_with_badge",
        locale: "en",
        member: { id: input.actorId, emailVerified: true },
      }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it.each([
    [new ListingError("BAD_REQUEST"), "BAD_REQUEST"],
    [{ code: "23505" }, "CONFLICT"],
    [{ code: "40001" }, "CONFLICT"],
    [{ code: "40P01" }, "CONFLICT"],
    [{ cause: { code: "23514" } }, "BAD_REQUEST"],
    [{ code: "23503" }, "BAD_REQUEST"],
  ] as const)("maps a persistence failure %#", async (failure, code) => {
    const database = { transaction: vi.fn().mockRejectedValue(failure) };
    await expect(
      decideSubmission(database as never, input),
    ).rejects.toMatchObject({ code });
  });

  it("preserves domain failures and unknown failures", async () => {
    const domain = new SubmissionError("NOT_FOUND");
    await expect(
      decideSubmission(
        { transaction: vi.fn().mockRejectedValue(domain) } as never,
        input,
      ),
    ).rejects.toBe(domain);

    const unknown = new Error("synthetic database outage");
    await expect(
      decideSubmission(
        { transaction: vi.fn().mockRejectedValue(unknown) } as never,
        input,
      ),
    ).rejects.toBe(unknown);
    await expect(
      decideSubmission(
        { transaction: vi.fn().mockRejectedValue({ code: "23505" }) } as never,
        { ...input, now: undefined },
      ),
    ).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it.each([
    [null, null],
    ["24000000-0000-4000-8000-000000000015", null],
  ])(
    "handles an absent decision recipient (%s, %s)",
    async (submitterUserId, submitterEmail) => {
      const submission = {
        id: input.id,
        status: "pending",
        listingKind: "paid",
        commercialReference: "24000000-0000-4000-8000-000000000099",
        proposal: { title: "Synthetic", disclosure: "Synthetic disclosure" },
        submitterUserId,
        submitterEmail,
        locale: "en",
        badgeNextCheckAt: null,
      };
      const tx = {
        execute: vi.fn().mockResolvedValue([]),
        select: vi.fn(() => ({
          from: (table: unknown) => ({
            where: () => ({
              for: async () => {
                if (table === memberRoles) return [{ role: "moderator" }];
                if (table === submissions) return [submission];
                return [];
              },
              limit: async () => [],
            }),
          }),
        })),
        update: vi.fn(() => ({ set: () => ({ where: async () => [] }) })),
        insert: vi.fn(() => ({ values: async () => [] })),
      };
      const database = {
        transaction: (callback: (value: typeof tx) => unknown) => callback(tx),
      };
      await expect(
        decideSubmission(database as never, {
          ...input,
          decision: "rejected",
          notes: "Synthetic required decision note.",
        }),
      ).resolves.toMatchObject({ status: "rejected" });
    },
  );

  it("does not send a review email after the member opts out", async () => {
    const submission = {
      id: input.id,
      status: "pending",
      listingKind: "paid",
      commercialReference: "24000000-0000-4000-8000-000000000099",
      proposal: { title: "Synthetic", disclosure: "Synthetic disclosure" },
      submitterUserId: "24000000-0000-4000-8000-000000000015",
      submitterEmail: null,
      locale: "en",
      badgeNextCheckAt: null,
    };
    const tx = {
      execute: vi.fn().mockResolvedValue([]),
      select: vi.fn(() => ({
        from: (table: unknown) => ({
          where: () => ({
            for: async () => {
              if (table === memberRoles) return [{ role: "moderator" }];
              if (table === submissions) return [submission];
              return [];
            },
            limit: async () =>
              table === memberPreferences ? [{ submissionEmails: false }] : [],
          }),
        }),
      })),
      update: vi.fn(() => ({ set: () => ({ where: async () => [] }) })),
      insert: vi.fn(() => ({ values: async () => [] })),
    };
    const database = {
      transaction: (callback: (value: typeof tx) => unknown) => callback(tx),
    };
    await expect(
      decideSubmission(database as never, {
        ...input,
        decision: "rejected",
        notes: "Synthetic required decision note.",
      }),
    ).resolves.toMatchObject({ status: "rejected" });
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("fails a replay whose immutable submission no longer exists", async () => {
    const tx = {
      execute: vi.fn().mockResolvedValue([]),
      select: vi.fn(() => ({
        from: (table: unknown) => ({
          where: () =>
            table === memberRoles
              ? { for: async () => [{ role: "moderator" }] }
              : table === moderationEvents
                ? {
                    limit: async () => [
                      {
                        requestHash: createHash("sha256")
                          .update(JSON.stringify({ ...input, now: undefined }))
                          .digest("hex"),
                        submissionId: input.id,
                      },
                    ],
                  }
                : Promise.resolve([]),
        }),
      })),
    };
    const database = {
      transaction: (callback: (value: typeof tx) => unknown) => callback(tx),
    };
    await expect(
      decideSubmission(database as never, input),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it.each([null, "24000000-0000-4000-8000-000000000099"])(
    "fails closed on corrupted commercial approval data (%s)",
    async (commercialReference) => {
      const tx = {
        execute: vi.fn().mockResolvedValue([]),
        select: vi.fn(() => ({
          from: (table: unknown) => ({
            where: () => ({
              for: async () => {
                if (table === memberRoles) return [{ role: "moderator" }];
                if (table === submissions)
                  return [
                    {
                      id: input.id,
                      status: "pending",
                      listingKind: "paid",
                      commercialReference,
                      proposal: { disclosure: null },
                    },
                  ];
                return [];
              },
              limit: async () => (table === moderationEvents ? [] : undefined),
            }),
          }),
        })),
      };
      const database = {
        transaction: (callback: (value: typeof tx) => unknown) => callback(tx),
      };
      await expect(
        decideSubmission(database as never, input),
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    },
  );
});
