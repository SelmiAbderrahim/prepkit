import { describe, expect, it } from "vitest";

import { movedPath } from "./moved-paths";

describe("movedPath", () => {
  it("moves the old sign-in path in every locale", () => {
    for (const locale of ["en", "es", "fr", "de", "ar", "ru", "zh", "ja"]) {
      expect(movedPath(`/${locale}/login`)).toBe(`/${locale}/sign-in`);
      expect(movedPath(`/${locale}/login/`)).toBe(`/${locale}/sign-in`);
    }
  });

  it.each([
    "/login",
    "/en",
    "/en/",
    "/en/login/reset",
    "/en/sign-in",
    "/en/pricing",
    "/pt/login",
  ])("leaves %s alone", (path) => {
    expect(movedPath(path)).toBeNull();
  });
});
