import { TRPCError } from "@trpc/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  read: vi.fn(),
  setLauncher: vi.fn(),
  complete: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/server/prepkit/guides", () => ({
  readGuidePreferences: mocks.read,
  setGuideLauncher: mocks.setLauncher,
  completeGuide: mocks.complete,
}));

import { type ErrorKey, translateError } from "@/lib/i18n/errors";
import type { Context } from "../context";
import { guideRouter } from "./guide";

const USER = "71000000-0000-4000-8000-0000000000b1";

function context(signedIn = true): Context {
  return {
    db: {} as Context["db"],
    session: signedIn
      ? ({
          user: { id: USER },
          session: { expiresAt: new Date("2099-01-01T00:00:00Z") },
        } as Context["session"])
      : null,
    locale: "en",
    ip: null,
    t: (key: ErrorKey) => translateError(key, "en"),
  } as Context;
}

async function code(promise: Promise<unknown>) {
  const error = await promise.catch((caught: unknown) => caught);
  expect(error).toBeInstanceOf(TRPCError);
  return (error as TRPCError).code;
}

beforeEach(() => {
  for (const mock of Object.values(mocks)) mock.mockReset();
  mocks.read.mockResolvedValue({ guideLauncher: true, guidesCompleted: [] });
  mocks.setLauncher.mockResolvedValue({ guideLauncher: false });
  mocks.complete.mockResolvedValue({ guidesCompleted: ["save-a-resource"] });
});

describe("guide (prompt 71 P7.1)", () => {
  it("refuses an anonymous caller", async () => {
    const caller = guideRouter.createCaller(context(false));
    expect(await code(caller.preferences())).toBe("UNAUTHORIZED");
    expect(await code(caller.setLauncher({ enabled: false }))).toBe(
      "UNAUTHORIZED",
    );
    expect(await code(caller.complete("save-a-resource"))).toBe("UNAUTHORIZED");
    expect(mocks.complete).not.toHaveBeenCalled();
  });

  it("scopes every read and write to the session member", async () => {
    const caller = guideRouter.createCaller(context());
    await caller.preferences();
    await caller.setLauncher({ enabled: false });
    await caller.complete("save-a-resource");
    expect(mocks.read).toHaveBeenCalledWith(expect.anything(), USER);
    expect(mocks.setLauncher).toHaveBeenCalledWith(
      expect.anything(),
      USER,
      false,
    );
    expect(mocks.complete).toHaveBeenCalledWith(
      expect.anything(),
      USER,
      "save-a-resource",
    );
  });

  it("accepts only a live guide id and a strict launcher input", async () => {
    const caller = guideRouter.createCaller(context());
    for (const bad of [
      "let-the-app-guide-you",
      "not-a-guide",
      "",
      { guide: "save-a-resource" },
    ])
      expect(await code(caller.complete(bad as never))).toBe("BAD_REQUEST");
    expect(
      await code(caller.setLauncher({ enabled: true, userId: "x" } as never)),
    ).toBe("BAD_REQUEST");
    expect(await code(caller.setLauncher({ enabled: "no" } as never))).toBe(
      "BAD_REQUEST",
    );
    expect(mocks.complete).not.toHaveBeenCalled();
    expect(mocks.setLauncher).not.toHaveBeenCalled();
  });

  it("hides a storage failure behind a translated internal error", async () => {
    mocks.complete.mockRejectedValue(
      new Error("connection refused at 10.0.0.1"),
    );
    const caller = guideRouter.createCaller(context());
    const error = (await caller
      .complete("save-a-resource")
      .catch((caught: unknown) => caught)) as TRPCError;
    expect(error.code).toBe("INTERNAL_SERVER_ERROR");
    expect(error.message).not.toContain("10.0.0.1");
  });
});
