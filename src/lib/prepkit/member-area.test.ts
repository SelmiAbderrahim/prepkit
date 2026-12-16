import { describe, expect, it } from "vitest";

import {
  ACCOUNT_EXPORT_FORMAT,
  ACCOUNT_EXPORT_VERSION,
  accountDeleteInput,
  accountExportInput,
  accountPreferencesInput,
  accountProfileInput,
  matchesAccountEmail,
  pickContinueTarget,
  validIsoDate,
} from "./member-area";

describe("prompt 37 member-area contracts", () => {
  it("validates settings, export, deletion, email matching, and dates", () => {
    expect(
      accountProfileInput.parse({
        name: "  Member  ",
        requestId: "request-37",
      }),
    ).toEqual({ name: "Member", requestId: "request-37" });
    expect(
      accountPreferencesInput.parse({
        locale: "ar",
        newsletterOptIn: true,
        submissionEmails: false,
        requestId: "request-37",
      }),
    ).toMatchObject({ locale: "ar", newsletterOptIn: true });
    expect(() =>
      accountPreferencesInput.parse({
        locale: "xx",
        newsletterOptIn: false,
        submissionEmails: true,
        requestId: "request-37",
      }),
    ).toThrow();
    expect(accountExportInput.parse({ requestId: "request-37" })).toEqual({
      requestId: "request-37",
    });
    expect(
      accountDeleteInput.parse({
        confirmEmail: " member@example.test ",
        requestId: "request-37",
      }),
    ).toEqual({ confirmEmail: "member@example.test", requestId: "request-37" });
    expect(
      matchesAccountEmail(" MEMBER@example.test ", "member@example.test"),
    ).toBe(true);
    expect(matchesAccountEmail("", "")).toBe(false);
    expect(
      matchesAccountEmail("other@example.test", "member@example.test"),
    ).toBe(false);
    expect(validIsoDate("2026-09-28T12:00:00.000Z")?.toISOString()).toBe(
      "2026-09-28T12:00:00.000Z",
    );
    expect(validIsoDate(null)).toBeNull();
    expect(validIsoDate("not-a-date")).toBeNull();
  });

  it("locks the key-free export envelope", () => {
    expect(ACCOUNT_EXPORT_FORMAT).toBe("prepkit-account-export");
    expect(ACCOUNT_EXPORT_VERSION).toBe(1);
  });
});

describe("pickContinueTarget (prompt 61 P4.6)", () => {
  const roadmap = {
    available: true,
    slug: "backend",
    title: "Backend",
    completed: 2,
    total: 5,
    updatedAt: "2026-10-05T00:00:00.000Z",
  };
  const session = {
    id: "s1",
    mode: "technical",
    status: "completed" as const,
    startedAt: "2026-10-04T00:00:00.000Z",
    endedAt: "2026-10-06T00:00:00.000Z",
    question: null,
  };

  it("picks the newer of the latest session and unfinished roadmap", () => {
    expect(
      pickContinueTarget({ interviews: [session], progress: [roadmap] }),
    ).toMatchObject({ kind: "session", id: "s1", at: session.endedAt });
    expect(
      pickContinueTarget({
        interviews: [{ ...session, endedAt: null, status: "active" }],
        progress: [roadmap],
      }),
    ).toMatchObject({ kind: "roadmap", slug: "backend" });
  });

  it("skips abandoned sessions, retired or finished roadmaps and bad dates", () => {
    expect(
      pickContinueTarget({
        interviews: [{ ...session, status: "abandoned" }],
        progress: [
          { ...roadmap, available: false },
          { ...roadmap, completed: 5 },
        ],
      }),
    ).toBeNull();
    expect(
      pickContinueTarget({
        interviews: [{ ...session, endedAt: "not a date" }],
        progress: [],
      }),
    ).toBeNull();
  });
});
