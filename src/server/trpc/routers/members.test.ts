import { describe, expect, it } from "vitest";

import { type ErrorKey, translateError } from "@/lib/i18n/errors";
import { PREPKIT_FEATURES } from "@/lib/prepkit/features";
import type { Context } from "../context";
import { membersRouter } from "./members";

const context = (signedIn: boolean): Context => ({
  db: {} as Context["db"],
  session: signedIn
    ? ({
        user: { id: "00000000-0000-0000-0000-000000000041" },
        session: { expiresAt: new Date("2099-01-01T00:00:00Z") },
      } as Context["session"])
    : null,
  locale: "en",
  t: (key: ErrorKey) => translateError(key, "en"),
  ip: "203.0.113.41",
});

describe("members.access", () => {
  it("returns every feature switch to a signed-in member", async () => {
    const { features } = await membersRouter
      .createCaller(context(true))
      .access();
    expect(Object.keys(features).sort()).toEqual([...PREPKIT_FEATURES].sort());
  });

  it("refuses a visitor", async () => {
    await expect(
      membersRouter.createCaller(context(false)).access(),
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });
});
