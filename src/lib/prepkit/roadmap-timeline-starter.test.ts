import { describe, expect, it } from "vitest";

import {
  pathChipValues,
  starterEffortHours,
  starterSteps,
  visibleStepIds,
} from "./roadmap-timeline";

/** Prompt 68: starter track helpers on the guided timeline. */
const steps = [
  { id: "a", starter: true, effortHours: 3 },
  { id: "b", starter: false, effortHours: 5 },
  { id: "c", effortHours: 2 },
  { id: "d", starter: true, effortHours: 4 },
];

describe("starterSteps and starterEffortHours", () => {
  it("keeps the flagged steps in page order", () => {
    expect(starterSteps(steps).map((step) => step.id)).toEqual(["a", "d"]);
  });

  it("sums starter hours and never estimates a gap", () => {
    expect(starterEffortHours(steps)).toBe(7);
    expect(
      starterEffortHours([
        { starter: true, effortHours: 3 },
        { starter: true, effortHours: null },
      ]),
    ).toBeNull();
    expect(starterEffortHours([{ starter: false, effortHours: 3 }])).toBeNull();
    expect(starterEffortHours([])).toBeNull();
  });
});

describe("pathChipValues", () => {
  it("counts the active step set", () => {
    expect(pathChipValues(steps)).toEqual({ steps: 4, hours: 14 });
    expect(pathChipValues(starterSteps(steps))).toEqual({
      steps: 2,
      hours: 7,
    });
    expect(pathChipValues([])).toEqual({ steps: 0, hours: null });
  });
});

describe("visibleStepIds", () => {
  const ids = ["a", "b", "c", "d"];
  const starter = new Set(["a", "d"]);

  it("shows every step on the full path", () => {
    expect(visibleStepIds(ids, "full", starter, new Set())).toEqual(ids);
  });

  it("shows starter steps and keeps completed ones on the starter path", () => {
    expect(visibleStepIds(ids, "starter", starter, new Set())).toEqual([
      "a",
      "d",
    ]);
    expect(visibleStepIds(ids, "starter", starter, new Set(["c"]))).toEqual([
      "a",
      "c",
      "d",
    ]);
  });

  it("falls back to the full path when there is no starter track", () => {
    expect(visibleStepIds(ids, "starter", new Set(), new Set())).toEqual(ids);
  });
});
