import { getTableConfig } from "drizzle-orm/pg-core";
import { describe, expect, it, vi } from "vitest";

import {
  type CompanyData,
  type QuestionData,
  questionData,
} from "@/lib/prepkit/companies";
import type { DB } from "@/server/db/client";
import {
  companies,
  companyQuestions,
  questions,
  seedEvidence,
  users,
} from "@/server/db/schema";
import { questionUpdateAllowed, writeEditorial } from "./company-questions";

const ADMIN_ID = "16000000-0000-4000-8000-000000000001";

const company: CompanyData = {
  slug: "missing-return-row",
  name: "Missing Return Row",
  logo: null,
  interviewProcess: [],
  allowsAI: "unknown",
  aiPolicyNotes: "Synthetic policy.",
  sourceUrl: "https://example.invalid/policy",
  sourcePublishedAt: "2026-09-20",
  verifiedAt: "2026-09-21",
  verifiedBy: ADMIN_ID,
  verificationStatus: "unverified",
  policyStaleDays: 90,
  salaries: [],
  status: "approved",
};

const question: QuestionData = questionData.parse({
  slug: "synthetic-question",
  title: "Synthetic question",
  body: "Synthetic original body.",
  topicId: "arrays",
  patternId: "two-pointers",
  difficulty: "easy",
  externalUrl: "https://example.invalid/problems/synthetic",
  source: "Synthetic fixture",
  license: "mit",
  sourceRepo: "tech-interview-handbook",
  sourceCommit: null,
  lastSynced: null,
  attribution: {
    sourceUrl: "https://example.invalid/source",
    party: "Synthetic Publisher",
    notice: "Synthetic fixture only.",
    licenseSnapshotHash: null,
    acquisitionMethod: "manual",
    contentHash: null,
    modificationNote: "Created for testing.",
    section: "directory",
  },
  listMemberships: ["blind_75"],
  status: "approved",
});

function questionRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "16000000-0000-4000-8000-000000000099",
    ...question,
    lastSynced: null,
    version: 1,
    createdAt: new Date("2026-09-20T00:00:00.000Z"),
    updatedAt: new Date("2026-09-20T00:00:00.000Z"),
    ...overrides,
  };
}

describe("writeEditorial defensive persistence contract", () => {
  it("materializes the prompt-15 foreign-key references", () => {
    const companyConfig = getTableConfig(companies);
    const joinConfig = getTableConfig(companyQuestions);
    expect(companyConfig.foreignKeys[0]?.reference()).toMatchObject({
      foreignTable: users,
    });
    expect(
      joinConfig.foreignKeys.map((key) => key.reference().foreignTable),
    ).toEqual([companies, questions]);
    expect(
      getTableConfig(seedEvidence).foreignKeys[0]?.reference(),
    ).toBeDefined();
  });

  it("rejects unsafe evidence and invalid company-reference combinations before persistence", async () => {
    const db = { transaction: vi.fn() } as unknown as DB;
    const base = {
      aggregate: "company" as const,
      action: "create" as const,
      actorId: ADMIN_ID,
      idempotencyKey: "validation-only",
      reason: "Exercise prompt 21 evidence validation",
      data: company,
    };
    await expect(
      writeEditorial(db, {
        ...base,
        policyEvidence: [
          {
            sourceUrl: "https://user:secret@example.com/policy",
            sourcePublishedAt: "2026-09-20",
            evidenceStatus: "unverified",
            contentHash: "a".repeat(64),
          },
        ],
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      writeEditorial(db, {
        ...base,
        policyEvidence: [
          {
            sourceUrl: "https://:secret@example.com/policy",
            sourcePublishedAt: "2026-09-20",
            evidenceStatus: "unverified",
            contentHash: "b".repeat(64),
          },
        ],
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    const duplicate = [
      {
        companyId: ADMIN_ID,
        directAnswer: "Synthetic direct answer.",
        sortOrder: 0,
      },
      {
        companyId: ADMIN_ID,
        directAnswer: "Duplicate synthetic direct answer.",
        sortOrder: 1,
      },
    ];
    await expect(
      writeEditorial(db, { ...base, companyReferences: duplicate }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      writeEditorial(db, {
        ...base,
        action: "retire",
        id: ADMIN_ID,
        version: 1,
        companyReferences: duplicate.slice(0, 1),
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(db.transaction).not.toHaveBeenCalled();
  });

  it("rejects either future AI-policy evidence date before persistence", async () => {
    const db = { transaction: vi.fn() } as unknown as DB;
    const base = {
      aggregate: "company" as const,
      action: "create" as const,
      actorId: ADMIN_ID,
      idempotencyKey: "future-policy-date",
      reason: "Exercise prompt 39 policy-date guard",
    };
    await expect(
      writeEditorial(db, {
        ...base,
        data: { ...company, verifiedAt: "2999-01-01" },
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      writeEditorial(db, {
        ...base,
        data: { ...company, sourcePublishedAt: "2999-01-01" },
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(db.transaction).not.toHaveBeenCalled();
  });

  it("fails closed when an insert unexpectedly returns no entity id", async () => {
    let selectCount = 0;
    const tx = {
      select: vi.fn(() => {
        selectCount += 1;
        if (selectCount === 1) {
          const actor = {
            from: vi.fn(() => actor),
            where: vi.fn(() => actor),
            for: vi.fn(async () => [{ role: "admin" }]),
          };
          return actor;
        }
        const prior = {
          from: vi.fn(() => prior),
          where: vi.fn(async () => []),
        };
        return prior;
      }),
      execute: vi.fn(async () => []),
      insert: vi.fn(() => ({
        values: vi.fn(() => ({ returning: vi.fn(async () => []) })),
      })),
    };
    const db = {
      transaction: vi.fn(async (task: (value: typeof tx) => unknown) =>
        task(tx),
      ),
    } as unknown as DB;

    await expect(
      writeEditorial(db, {
        aggregate: "company",
        action: "create",
        actorId: ADMIN_ID,
        idempotencyKey: "missing-return-id",
        reason: "Exercise defensive insert handling",
        data: company,
      }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("fails closed when a legacy question has no source registry", async () => {
    let selectCount = 0;
    const tx = {
      select: vi.fn(() => {
        selectCount += 1;
        return {
          from: vi.fn(() => ({
            where: vi.fn(() => {
              if (selectCount === 1)
                return { for: async () => [{ role: "admin" }] };
              if (selectCount === 2) return Promise.resolve([]);
              return {
                for: async () => [
                  questionRow({
                    sourceRepo: null,
                    sourceCommit: null,
                    externalUrl: "https://neetcode.io/problems/legacy",
                  }),
                ],
              };
            }),
          })),
        };
      }),
      execute: vi.fn(async () => []),
    };
    const db = {
      transaction: vi.fn(async (task: (value: typeof tx) => unknown) =>
        task(tx),
      ),
    } as unknown as DB;

    await expect(
      writeEditorial(db, {
        aggregate: "question",
        action: "update",
        actorId: ADMIN_ID,
        idempotencyKey: "missing-question-source",
        reason: "Reject legacy provenance replacement",
        id: "16000000-0000-4000-8000-000000000099",
        version: 1,
        data: question,
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(selectCount).toBe(3);
  });
});

describe("questionUpdateAllowed link-only and provenance matrix", () => {
  it("allows unrestricted original records and rejects changed ingested provenance", () => {
    expect(questionUpdateAllowed(questionRow() as never, null, question)).toBe(
      true,
    );
    expect(
      questionUpdateAllowed(
        questionRow({
          sourceCommit: "a".repeat(40),
          lastSynced: new Date("2026-09-20T00:00:00.000Z"),
        }) as never,
        null,
        {
          ...question,
          sourceCommit: "b".repeat(40),
          lastSynced: "2026-09-20T00:00:00.000Z",
        },
      ),
    ).toBe(false);
  });

  it("allows only title, URL, and status changes for a link-only question", () => {
    const current = questionRow({
      externalUrl: "https://neetcode.io/problems/synthetic",
    });
    const allowed = {
      ...question,
      externalUrl: "https://neetcode.io/problems/renamed",
      title: "Renamed synthetic question",
      status: "retired" as const,
    };
    expect(questionUpdateAllowed(current as never, null, allowed)).toBe(true);

    const mutations: Array<Partial<QuestionData>> = [
      { source: "Changed source" },
      { externalUrl: "https://example.invalid/no-longer-link-only" },
      { slug: "changed-slug" },
      { body: "Changed body" },
      { topicId: "graphs" },
      { patternId: "binary-search" },
      { difficulty: "hard" },
      { listMemberships: ["grind_75"] },
    ];
    for (const mutation of mutations) {
      expect(
        questionUpdateAllowed(current as never, null, {
          ...allowed,
          ...mutation,
        }),
      ).toBe(false);
    }
  });

  it("compares nullable sync timestamps and source classifications", () => {
    const current = questionRow({
      lastSynced: new Date("2026-09-20T00:00:00.000Z"),
    });
    expect(
      questionUpdateAllowed(current as never, "LINK_ONLY", {
        ...question,
        lastSynced: "2026-09-20T00:00:00.000Z",
      }),
    ).toBe(true);
  });
});
