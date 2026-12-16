import { translateError } from "@/lib/i18n/errors";
import { describe, expect, it } from "vitest";
import type { Context } from "../context";
import { supportRouter } from "./support";
const ctx = (signedIn: boolean): Context => ({
  db: {} as Context["db"],
  session: signedIn
    ? ({
        user: {
          id: "10000000-0000-4000-8000-000000000001",
          email: "member@example.test",
        },
      } as Context["session"])
    : null,
  locale: "en",
  ip: null,
  t: (key) => translateError(key, "en"),
});
describe("support route boundaries", () => {
  it("requires a session before any ticket read or action", async () => {
    const api = supportRouter.createCaller(ctx(false));
    await expect(api.memberList({ page: 0 })).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });
    await expect(
      api.memberDetail({ publicId: "PK-123ABC" }),
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    await expect(api.create({})).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });
  });
  it("returns localized validation errors without exposing invalid input", async () => {
    const api = supportRouter.createCaller(ctx(true));
    await expect(
      api.create({ body: "private invalid content" }),
    ).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: translateError("supportValidation", "en"),
    });
  });
});
