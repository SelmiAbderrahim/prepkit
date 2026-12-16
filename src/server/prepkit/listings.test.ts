import { describe, expect, it, vi } from "vitest";

import { listingData } from "@/lib/prepkit/listings";
import {
  categories,
  difficultyLevels,
  languages,
  licenses,
  listingAuditEvents,
  listingCategories,
  listingLanguages,
  listingRoles,
  listingTags,
  listings,
  memberRoles,
  roles,
  sourceRepositories,
  topics,
} from "@/server/db/schema";
import {
  ListingError,
  createListingFromSubmission,
  linkOnlyListingUpdateAllowed,
  writeListing,
} from "./listings";

const ACTOR_ID = "14000000-0000-4000-8000-000000000031";

function data() {
  return listingData.parse({
    slug: "service-fixture",
    title: "Service Fixture",
    description: "Synthetic original fixture description.",
    url: "https://example.invalid/service-fixture",
    type: "resource",
    difficulty: "medium",
    priceModel: "free",
    priceMinor: null,
    currency: null,
    featured: false,
    sponsored: false,
    disclosure: null,
    sourceRepo: "tech-interview-handbook",
    sourceCommit: null,
    license: "mit",
    lastSynced: null,
    contentMode: "original",
    attribution: {
      sourceUrl: "https://example.invalid/source",
      party: "Synthetic Fixture Publisher",
      notice: "Synthetic test notice.",
      licenseSnapshotHash: null,
      acquisitionMethod: "manual",
      contentHash: null,
      modificationNote: "Created for testing.",
      section: "directory",
    },
    categories: ["algorithms"],
    tags: ["arrays"],
    roles: ["software-engineer"],
    languages: ["typescript"],
  });
}

function writeInput() {
  return {
    action: "create" as const,
    actorId: ACTOR_ID,
    idempotencyKey: "service-fixture-key",
    reason: "Synthetic service test",
    data: data(),
  };
}

describe("writeListing defensive error mapping", () => {
  it("validates and authorizes the submission-owned listing path", async () => {
    await expect(
      createListingFromSubmission({} as never, {
        actorId: ACTOR_ID,
        submissionId: "14000000-0000-4000-8000-000000000099",
        submittedBy: null,
        reason: "Synthetic",
        data: { ...data(), priceMinor: 1.5 } as never,
      }),
    ).rejects.toEqual(new ListingError("BAD_REQUEST"));

    const tx = {
      select: () => ({
        from: () => ({
          where: () => ({ for: async () => [{ role: "member" }] }),
        }),
      }),
    };
    await expect(
      createListingFromSubmission(tx as never, {
        actorId: ACTOR_ID,
        submissionId: "14000000-0000-4000-8000-000000000099",
        submittedBy: null,
        reason: "Synthetic",
        data: data(),
      }),
    ).rejects.toEqual(new ListingError("FORBIDDEN"));
  });

  it("rejects malformed raw input before opening a transaction", async () => {
    const database = { transaction: vi.fn() };
    await expect(
      writeListing(database as never, {
        ...writeInput(),
        data: { ...data(), priceMinor: 1.5 } as never,
      }),
    ).rejects.toEqual(new ListingError("BAD_REQUEST"));
    expect(database.transaction).not.toHaveBeenCalled();
  });

  it("rejects a locked field change through the write boundary for a link-only listing", async () => {
    const current = {
      id: "14000000-0000-4000-8000-000000000040",
      ...data(),
      status: "pending",
      promotionEndsAt: null,
      lastSynced: null,
      submittedBy: ACTOR_ID,
      version: 1,
      createdAt: new Date("2026-09-20T00:00:00.000Z"),
      updatedAt: new Date("2026-09-20T00:00:00.000Z"),
    };
    let selectCount = 0;
    const tx = {
      execute: vi.fn(async () => []),
      select: vi.fn(() => {
        selectCount += 1;
        return {
          from: () => ({
            where: () => {
              if (selectCount === 1)
                return { for: async () => [{ role: "admin" }] };
              if (selectCount === 2) return Promise.resolve([]);
              if (selectCount === 3) return { for: async () => [current] };
              return {
                for: async () => [{ classification: "LINK_ONLY" }],
              };
            },
          }),
        };
      }),
    };
    const database = {
      transaction: (callback: (value: typeof tx) => unknown) => callback(tx),
    };
    await expect(
      writeListing(database as never, {
        action: "update",
        actorId: ACTOR_ID,
        idempotencyKey: "link-only-write-guard",
        reason: "Reject locked description change",
        id: current.id,
        version: 1,
        status: "approved",
        data: { ...data(), description: "Changed locked description." },
      }),
    ).rejects.toEqual(new ListingError("BAD_REQUEST"));
    expect(selectCount).toBe(4);
  });

  it.each(["23505", "40001", "40P01"])(
    "maps database code %s to a conflict",
    async (code) => {
      const database = {
        transaction: vi.fn().mockRejectedValue({ code }),
      };
      await expect(
        writeListing(database as never, writeInput()),
      ).rejects.toEqual(new ListingError("CONFLICT"));
    },
  );

  it.each(["23514", "23503"])(
    "maps nested database code %s to a validation error",
    async (code) => {
      const database = {
        transaction: vi.fn().mockRejectedValue({ cause: { code } }),
      };
      await expect(
        writeListing(database as never, writeInput()),
      ).rejects.toEqual(new ListingError("BAD_REQUEST"));
    },
  );

  it("rethrows unknown failures without leaking or relabeling them", async () => {
    const failure = new Error("synthetic unavailable database");
    const database = { transaction: vi.fn().mockRejectedValue(failure) };
    await expect(writeListing(database as never, writeInput())).rejects.toBe(
      failure,
    );
  });

  it("turns a defensive empty INSERT result into a conflict", async () => {
    const tx = {
      select: vi.fn(() => ({
        from: (table: unknown) => ({
          where: () =>
            table === listingAuditEvents
              ? Promise.resolve([])
              : {
                  for: async () => {
                    if (table === memberRoles) return [{ role: "admin" }];
                    if (table === sourceRepositories)
                      return [
                        {
                          id: "tech-interview-handbook",
                          licenseId: "mit",
                          classification: "EMBED_WITH_ATTRIBUTION",
                        },
                      ];
                    if (table === licenses)
                      return [
                        { id: "mit", embeddable: true, shareAlike: false },
                      ];
                    return [];
                  },
                  limit: async () => [{ id: "fixture-registry-row" }],
                },
        }),
      })),
      execute: vi.fn().mockResolvedValue([]),
      insert: vi.fn((table: unknown) => ({
        values: () => ({
          returning: async () => (table === listings ? [] : [{}]),
        }),
      })),
    };
    const database = {
      transaction: (callback: (value: typeof tx) => unknown) => callback(tx),
    };

    await expect(writeListing(database as never, writeInput())).rejects.toEqual(
      new ListingError("CONFLICT"),
    );
    await expect(
      createListingFromSubmission(tx as never, {
        actorId: ACTOR_ID,
        submissionId: "14000000-0000-4000-8000-000000000098",
        submittedBy: null,
        reason: "Synthetic submission approval without source timestamp",
        data: data(),
      }),
    ).rejects.toEqual(new ListingError("CONFLICT"));
    await expect(
      createListingFromSubmission(tx as never, {
        actorId: ACTOR_ID,
        submissionId: "14000000-0000-4000-8000-000000000099",
        submittedBy: null,
        reason: "Synthetic submission approval",
        data: {
          ...data(),
          sourceRepo: null,
          sourceCommit: null,
          license: null,
          lastSynced: "2026-09-26T08:00:00.000Z",
          attribution: {
            ...data().attribution,
            acquisitionMethod: "submission",
            contentHash: "a".repeat(64),
          },
        },
      }),
    ).rejects.toEqual(new ListingError("CONFLICT"));
    expect(tx.select).toHaveBeenCalled();
    expect([
      categories,
      topics,
      roles,
      languages,
      difficultyLevels,
    ]).toHaveLength(5);
  });
});

describe("link-only listing editor guard", () => {
  function current(overrides: Record<string, unknown> = {}) {
    return {
      id: "14000000-0000-4000-8000-000000000041",
      ...data(),
      url: "https://neetcode.io/practice/synthetic",
      promotionEndsAt: null,
      lastSynced: null,
      submittedBy: null,
      status: "approved",
      version: 1,
      createdAt: new Date("2026-09-20T00:00:00.000Z"),
      updatedAt: new Date("2026-09-20T00:00:00.000Z"),
      ...overrides,
    };
  }

  function transaction(
    classification: string | null,
    joinOverrides: Record<string, readonly string[]> = {},
  ) {
    const joinIds = new Map<unknown, readonly string[]>([
      [listingCategories, joinOverrides.categories ?? ["algorithms"]],
      [listingTags, joinOverrides.tags ?? ["arrays"]],
      [listingRoles, joinOverrides.roles ?? ["software-engineer"]],
      [listingLanguages, joinOverrides.languages ?? ["typescript"]],
    ]);
    return {
      select: vi.fn(() => ({
        from: (table: unknown) => ({
          where: () =>
            table === sourceRepositories
              ? {
                  for: async () => (classification ? [{ classification }] : []),
                }
              : Promise.resolve(
                  (joinIds.get(table) ?? []).map((id) => ({ id })),
                ),
        }),
      })),
    };
  }

  it("allows unrestricted records and keeps a link-only record link-only", async () => {
    const unrestricted = current({
      sourceRepo: null,
      url: "https://example.invalid/resource",
      attribution: {
        ...data().attribution,
        sourceUrl: "https://example.invalid/source",
      },
    });
    await expect(
      linkOnlyListingUpdateAllowed(
        transaction(null) as never,
        unrestricted as never,
        { ...data(), sourceRepo: null } as never,
      ),
    ).resolves.toBe(true);

    await expect(
      linkOnlyListingUpdateAllowed(
        transaction(null) as never,
        current() as never,
        { ...data(), url: "https://example.invalid/not-link-only" },
      ),
    ).resolves.toBe(false);
  });

  it("rejects every locked metadata change on link-only records", async () => {
    const base = {
      ...data(),
      url: "https://neetcode.io/practice/renamed",
      title: "Allowed title change",
    };
    const changes: Array<Record<string, unknown>> = [
      { slug: "changed-slug" },
      { description: "Changed description" },
      { publisher: "Unreviewed publisher" },
      { type: "course" },
      { difficulty: "hard" },
      { priceModel: "paid" },
      { priceMinor: 100 },
      { currency: "USD" },
      { featured: true },
      { sponsored: true },
      { disclosure: "Changed disclosure" },
      { promotionEndsAt: "2026-10-20T00:00:00.000Z" },
      { sourceRepo: "free-programming-books" },
      { sourceCommit: "a".repeat(40) },
      { license: "cc-by-4.0" },
      { lastSynced: "2026-09-20T00:00:00.000Z" },
      { contentMode: "derived" },
      { attribution: { ...base.attribution, notice: "Changed notice" } },
    ];
    for (const change of changes) {
      await expect(
        linkOnlyListingUpdateAllowed(
          transaction(null) as never,
          current() as never,
          { ...base, ...change } as never,
        ),
      ).resolves.toBe(false);
    }
  });

  it("compares every taxonomy join and accepts an unchanged locked record", async () => {
    const base = {
      ...data(),
      url: "https://neetcode.io/practice/renamed",
      title: "Allowed title change",
      promotionEndsAt: "2026-10-20T00:00:00.000Z",
      lastSynced: "2026-09-20T00:00:00.000Z",
    };
    const locked = current({
      promotionEndsAt: new Date(base.promotionEndsAt),
      lastSynced: new Date(base.lastSynced),
    });
    for (const [key, ids] of [
      ["categories", ["architecture"]],
      ["tags", ["graphs"]],
      ["roles", ["data-engineer"]],
      ["languages", ["python"]],
    ] as const) {
      await expect(
        linkOnlyListingUpdateAllowed(
          transaction("LINK_ONLY", { [key]: ids }) as never,
          locked as never,
          base,
        ),
      ).resolves.toBe(false);
    }
    await expect(
      linkOnlyListingUpdateAllowed(
        transaction("LINK_ONLY") as never,
        locked as never,
        base,
      ),
    ).resolves.toBe(true);
  });
});
