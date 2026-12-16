import { TRPCError } from "@trpc/server";
import { describe, expect, it } from "vitest";

import type { Context } from "../context";
import { appRouter } from "../root";
import { makeCtx } from "./test-helpers";

/**
 * Every protected procedure MUST reject anonymous callers with a
 * translated `unauthorized` message. This test sweeps the full protected
 * surface area in one place so a future router that forgets
 * `protectedProcedure` is caught immediately.
 */

const STUB_DB = {} as Context["db"];

function anon() {
  return appRouter.createCaller(makeCtx({ db: STUB_DB, session: null }));
}

const ID = "00000000-0000-4000-8000-000000000001";
const protectedProcedures: Array<{
  name: string;
  run: () => Promise<unknown>;
}> = [
  { name: "members.access", run: () => anon().members.access() },
  { name: "account.overview", run: () => anon().account.overview() },
  { name: "guide.preferences", run: () => anon().guide.preferences() },
  { name: "interview.models", run: () => anon().interview.models() },
  {
    name: "interview.read",
    run: () => anon().interview.read({ sessionId: ID }),
  },
  {
    name: "interview.delete",
    run: () => anon().interview.delete({ sessionId: ID }),
  },
  { name: "jobs.list", run: () => anon().jobs.list() },
  { name: "drills.overview", run: () => anon().drills.overview() },
  {
    name: "support.memberList",
    run: () => anon().support.memberList({ page: 0 }),
  },
];

describe("protected procedures reject anonymous callers", () => {
  for (const { name, run } of protectedProcedures) {
    it(`rejects ${name} with translated UNAUTHORIZED`, async () => {
      try {
        await run();
        throw new Error("expected throw");
      } catch (e) {
        expect(e).toBeInstanceOf(TRPCError);
        expect((e as TRPCError).code).toBe("UNAUTHORIZED");
        expect((e as TRPCError).message).toBe(
          "You must be signed in to do this.",
        );
      }
    });
  }
});
