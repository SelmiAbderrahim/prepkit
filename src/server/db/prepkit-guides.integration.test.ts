// @vitest-environment node
// Prompt 71 P7.7: "Guide me" preferences against a real database. `guide.complete` is idempotent and accepts only a
// live guide id; `setLauncher` upserts; every write stays with its member.
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

vi.mock("server-only", () => ({}));

import { TRPCError } from "@trpc/server";

import { type ErrorKey, translateError } from "@/lib/i18n/errors";
import type { Context } from "@/server/trpc/context";
import { guideRouter } from "@/server/trpc/routers/guide";
import { MEMBERS, type MemberDb, openMemberDb } from "@/test/prepkit-member-db";

let h: MemberDb;

beforeAll(async () => {
  h = await openMemberDb();
}, 60_000);
beforeEach(async () => {
  await h.reset();
});
afterAll(async () => {
  await h?.close();
});

function caller(userId: string) {
  return guideRouter.createCaller({
    db: h.db as unknown as Context["db"],
    session: {
      user: { id: userId },
      session: { expiresAt: new Date("2099-01-01T00:00:00Z") },
    } as Context["session"],
    locale: "en",
    ip: null,
    t: (key: ErrorKey) => translateError(key, "en"),
  } as Context);
}

async function rowOf(userId: string) {
  const rows = await h.sql<
    { guide_launcher: boolean; guides_completed: string[] }[]
  >`select guide_launcher, guides_completed from prepkit_member_preferences where user_id = ${userId}`;
  return rows[0] ?? null;
}

describe("guide preferences (prompt 71 P7.1)", () => {
  it("defaults to the launcher on and nothing finished, without writing a row", async () => {
    expect(await caller(MEMBERS.first).preferences()).toEqual({
      guideLauncher: true,
      guidesCompleted: [],
    });
    expect(await rowOf(MEMBERS.first)).toBeNull();
  });

  it("records a finished guide once, however often it is sent", async () => {
    const api = caller(MEMBERS.first);
    await api.complete("save-a-resource");
    await api.complete("save-a-resource");
    await Promise.all([
      api.complete("find-a-resource"),
      api.complete("find-a-resource"),
      api.complete("save-a-resource"),
    ]);
    const row = await rowOf(MEMBERS.first);
    expect([...(row?.guides_completed ?? [])].sort()).toEqual([
      "find-a-resource",
      "save-a-resource",
    ]);
    expect((await api.preferences()).guidesCompleted).toEqual([
      "find-a-resource",
      "save-a-resource",
    ]);
  });

  it("rejects anything but a live guide id and writes nothing", async () => {
    const api = caller(MEMBERS.first);
    for (const bad of [
      "let-the-app-guide-you",
      "drop table users",
      "SAVE-A-RESOURCE",
      ["save-a-resource"],
    ]) {
      const error = await api
        .complete(bad as never)
        .catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(TRPCError);
      expect((error as TRPCError).code).toBe("BAD_REQUEST");
    }
    expect(await rowOf(MEMBERS.first)).toBeNull();
  });

  it("switches the launcher with an upsert and keeps finished guides", async () => {
    const api = caller(MEMBERS.first);
    await api.complete("study-with-flashcards");
    await api.setLauncher({ enabled: false });
    await api.setLauncher({ enabled: false });
    expect(await rowOf(MEMBERS.first)).toEqual({
      guide_launcher: false,
      guides_completed: ["study-with-flashcards"],
    });
    await api.setLauncher({ enabled: true });
    expect((await api.preferences()).guideLauncher).toBe(true);
  });

  it("keeps each member's preferences to that member", async () => {
    await caller(MEMBERS.first).complete("save-a-resource");
    await caller(MEMBERS.first).setLauncher({ enabled: false });
    expect(await caller(MEMBERS.other).preferences()).toEqual({
      guideLauncher: true,
      guidesCompleted: [],
    });
  });
});
