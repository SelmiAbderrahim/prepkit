import { describe, expect, it } from "vitest";

import { practiceIntentPath, signInIntent } from "./sign-in-intent";

describe("sign-in intent from the validated return path", () => {
  it.each([
    [null, null],
    ["/en/search?q=graph", null],
    ["/en/member/interviews", { kind: "practice", mode: null, draft: false }],
    [
      "/ja/member/interviews?mode=system_design&draft=1",
      { kind: "practice", mode: "system_design", draft: true },
    ],
    [
      "/en/member/interviews?mode=freestyle",
      { kind: "practice", mode: null, draft: false },
    ],
    ["/en/member/saved", { kind: "save" }],
    ["/en/listings/grind-75?save=1", { kind: "save" }],
    ["/en/listings/grind-75", null],
    ["/en/member/progress", { kind: "track" }],
    ["/en/roadmaps/backend-engineer", { kind: "track" }],
  ] as const)("%s", (next, expected) => {
    expect(signInIntent(next)).toEqual(expected);
  });

  it("builds the return paths the landing CTAs carry", () => {
    expect(practiceIntentPath("behavioral")).toBe(
      "/member/interviews?mode=behavioral",
    );
    expect(practiceIntentPath("system_design", { draft: true })).toBe(
      "/member/interviews?mode=system_design&draft=1",
    );
    expect(signInIntent(`/en${practiceIntentPath("technical")}`)).toEqual({
      kind: "practice",
      mode: "technical",
      draft: false,
    });
  });
});
