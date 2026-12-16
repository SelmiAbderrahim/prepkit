import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  createItemReport: vi.fn(),
  checkPrepkitRateLimit: vi.fn(),
}));

vi.mock("@/server/prepkit/member-actions", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/server/prepkit/member-actions")>();
  return { ...actual, createItemReport: mocks.createItemReport };
});
vi.mock("@/server/prepkit/rate-limits", () => ({
  checkPrepkitRateLimit: mocks.checkPrepkitRateLimit,
}));

import { type ErrorKey, translateError } from "@/lib/i18n/errors";
import { MemberActionError } from "@/server/prepkit/member-actions";
import type { Context } from "../context";
import { legalReportsRouter } from "./legal-reports";

const USER_ID = "44000000-0000-4000-8000-000000000001";
const TARGET_ID = "44000000-0000-4000-8000-000000000002";
const REPORT_ID = "44000000-0000-4000-8000-000000000003";
const input = {
  targetType: "company" as const,
  targetId: TARGET_ID,
  reason: "outdated_policy" as const,
  details: "The dated policy source should be reviewed.",
  locale: "en" as const,
  requestId: "p44-legal-report-request",
};

function db(rows: unknown[] = []) {
  const auditValues = vi.fn(() => ({
    onConflictDoNothing: vi.fn().mockResolvedValue(undefined),
  }));
  const tx = {
    insert: vi.fn(() => ({ values: auditValues })),
  };
  const offset = vi.fn().mockResolvedValue(rows);
  const database = {
    transaction: vi.fn(async (callback: (value: typeof tx) => unknown) =>
      callback(tx),
    ),
    select: vi.fn(() => ({
      from: vi.fn(() => ({
        orderBy: vi.fn(() => ({
          limit: vi.fn(() => ({ offset })),
        })),
      })),
    })),
  };
  return { database, auditValues, offset };
}

function context(
  database: ReturnType<typeof db>["database"],
  locale: "en" | "ar" = "en",
  signedIn = true,
): Context {
  return {
    db: database as unknown as Context["db"],
    session: signedIn
      ? ({
          user: { id: USER_ID },
          session: { expiresAt: new Date("2099-01-01T00:00:00Z") },
        } as Context["session"])
      : null,
    locale,
    ip: "198.51.100.44",
    t: (key: ErrorKey) => translateError(key, locale),
  };
}

beforeEach(() => {
  for (const mock of Object.values(mocks)) mock.mockReset();
  mocks.createItemReport.mockResolvedValue({ id: REPORT_ID, status: "open" });
  mocks.checkPrepkitRateLimit.mockResolvedValue({
    ok: true,
    remaining: 4,
    retryAfterMs: 0,
  });
});

describe("legal correction intake", () => {
  it("requires a member and validates strict, secret-free input", async () => {
    const fixture = db();
    await expect(
      legalReportsRouter
        .createCaller(context(fixture.database, "en", false))
        .create(input),
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });

    const caller = legalReportsRouter.createCaller(
      context(fixture.database, "ar"),
    );
    await expect(
      caller.create({ ...input, unexpected: true } as never),
    ).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: translateError("memberActionValidation", "ar"),
    });
    await expect(
      caller.create({
        ...input,
        details: "sk-syntheticcredential000000000",
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(mocks.createItemReport).not.toHaveBeenCalled();
  });

  it("rate-limits by member, creates one report, and records hashed audit evidence", async () => {
    const fixture = db();
    const caller = legalReportsRouter.createCaller(context(fixture.database));
    await expect(caller.create(input)).resolves.toEqual({
      id: REPORT_ID,
      status: "open",
    });
    expect(mocks.checkPrepkitRateLimit).toHaveBeenCalledWith(
      "prepkit.members.report",
      { ip: "198.51.100.44", subject: USER_ID },
    );
    expect(mocks.createItemReport).toHaveBeenCalledWith(
      expect.anything(),
      USER_ID,
      input,
    );
    expect(fixture.auditValues).toHaveBeenCalledWith({
      actorUserId: USER_ID,
      aggregate: "item_report",
      entityId: REPORT_ID,
      action: "legal_report_received",
      reason: input.reason,
      idempotencyKey: `legal-report:${REPORT_ID}`,
      requestHash: expect.stringMatching(/^[a-f0-9]{64}$/),
    });

    mocks.checkPrepkitRateLimit.mockResolvedValue({
      ok: false,
      remaining: 0,
      retryAfterMs: 60_000,
    });
    await expect(caller.create(input)).rejects.toMatchObject({
      code: "TOO_MANY_REQUESTS",
    });
  });

  it.each([
    [new MemberActionError("NOT_FOUND"), "NOT_FOUND"],
    [new MemberActionError("CONFLICT"), "CONFLICT"],
    [new Error("synthetic database failure"), "INTERNAL_SERVER_ERROR"],
  ] as const)(
    "maps service failure %# without leaking it",
    async (error, code) => {
      mocks.createItemReport.mockRejectedValue(error);
      const fixture = db();
      await expect(
        legalReportsRouter
          .createCaller(context(fixture.database))
          .create(input),
      ).rejects.toMatchObject({ code });
    },
  );
});
