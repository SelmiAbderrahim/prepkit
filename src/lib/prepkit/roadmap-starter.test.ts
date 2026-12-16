import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { type RoadmapSeedFile, validateRoadmapSeed } from "./roadmap-seed";
import {
  ROADMAP_STARTER_MAX_STEPS,
  ROADMAP_STARTER_MIN_STEPS,
  type RoadmapStarterFile,
  definitionSteps,
  roadmapStarterFile,
  roadmapStarterIssues,
  validateRoadmapStarter,
} from "./roadmap-starter";

const definitions = validateRoadmapSeed(
  JSON.parse(
    readFileSync("data/prepkit-seed/roadmap-definitions.json", "utf8"),
  ),
);
const committed = JSON.parse(
  readFileSync("data/prepkit-seed/roadmap-starter.json", "utf8"),
);
const rolePages = (
  JSON.parse(readFileSync("data/prepkit-seed/directory-pages.json", "utf8"))
    .pages as Array<{ family: string; slug: string }>
)
  .filter((page) => page.family === "role")
  .map((page) => page.slug);

/** A small original roadmap with a section, for crafted inputs. */
const node = (
  key: string,
  parentKey: string | null,
  position: number,
  extra: Record<string, unknown> = {},
) => ({
  key,
  parentKey,
  title: `Node ${key}`,
  directAnswer: `About ${key}.`,
  position,
  effortHours: 4,
  targets: [
    { kind: "listing", slug: `${key}-a` },
    { kind: "listing", slug: `${key}-b` },
  ],
  ...extra,
});
const fixture: RoadmapSeedFile = {
  version: 2,
  reviewedAt: "2026-12-13T00:00:00.000Z",
  roadmaps: [
    {
      slug: "p68-original",
      title: "P68 original",
      description: "Synthetic original roadmap.",
      roleId: "backend-engineer",
      topicId: null,
      origin: "original",
      selection: { mode: "minimum-nodes", minimumResolvedNodes: 1 },
      nodes: [
        node("root", null, 0, { targets: [] }),
        node("a", "root", 0),
        node("b", "root", 1),
        node("section", "root", 2, { targets: [] }),
        node("c", "section", 0),
        node("d", "section", 1),
        node("weak", "root", 3, {
          targets: [{ kind: "listing", slug: "weak-a" }],
          support: {
            level: "weak",
            reason: "Only one approved record covers this step today.",
          },
        }),
        node("e", "root", 4),
        node("f", "root", 5),
        node("g", "root", 6),
        node("h", "root", 7),
        node("i", "root", 8),
        node("j", "root", 9),
        node("k", "root", 10),
        node("l", "root", 11),
        node("m", "root", 12),
        node("n", "root", 13),
      ],
    } as never,
    {
      slug: "p68-derived",
      title: "P68 derived",
      description: "Synthetic derived roadmap.",
      roleId: "software-engineer",
      topicId: null,
      origin: "derived",
      selection: { mode: "all-targets" },
      nodes: [
        node("root", null, 0, { targets: [] }),
        node("x", "root", 0),
        node("y", "root", 1),
        node("z", "root", 2),
      ],
    } as never,
  ],
};
const file = (
  roadmaps: RoadmapStarterFile["roadmaps"],
): RoadmapStarterFile => ({
  version: 1,
  reviewedAt: "2026-12-13T00:00:00.000Z",
  roadmaps,
});

describe("prompt 68 starter track contract", () => {
  it("validates the committed starter file against the reviewed definitions", () => {
    const parsed = roadmapStarterFile.parse(committed);
    expect(roadmapStarterIssues(parsed, definitions, rolePages)).toEqual([]);
    expect(() =>
      validateRoadmapStarter(committed, definitions, rolePages),
    ).not.toThrow();
    // Every listed roadmap is PrepKit-written; no derived roadmap appears.
    const origin = new Map(
      definitions.roadmaps.map((roadmap) => [roadmap.slug, roadmap.origin]),
    );
    for (const entry of parsed.roadmaps)
      expect(origin.get(entry.slug)).toBe("original");
    expect(parsed.roadmaps.map((entry) => entry.slug)).not.toContain(
      "grind-75-by-topic",
    );
  });

  it("orders definition steps by tree position and skips sections", () => {
    expect(
      definitionSteps(fixture.roadmaps[0] as never).map((step) => step.key),
    ).toEqual([
      "a",
      "b",
      "c",
      "d",
      "weak",
      "e",
      "f",
      "g",
      "h",
      "i",
      "j",
      "k",
      "l",
      "m",
      "n",
    ]);
  });

  it("accepts a valid crafted pick", () => {
    expect(
      roadmapStarterIssues(
        file([{ slug: "p68-original", steps: ["a", "b", "c"] }]),
        fixture,
      ),
    ).toEqual([]);
  });

  it("rejects a derived roadmap", () => {
    expect(
      roadmapStarterIssues(
        file([{ slug: "p68-derived", steps: ["x", "y", "z"] }]),
        fixture,
      ),
    ).toEqual(["not-original:p68-derived"]);
  });

  it("rejects an unknown roadmap", () => {
    expect(
      roadmapStarterIssues(
        file([{ slug: "p68-missing", steps: ["a", "b", "c"] }]),
        fixture,
      ),
    ).toEqual(["unknown-roadmap:p68-missing"]);
  });

  it("rejects a section key and the root instead of a step", () => {
    expect(
      roadmapStarterIssues(
        file([{ slug: "p68-original", steps: ["a", "section", "c"] }]),
        fixture,
      ),
    ).toEqual(["not-a-step:p68-original:section"]);
    expect(
      roadmapStarterIssues(
        file([{ slug: "p68-original", steps: ["root", "a", "c"] }]),
        fixture,
      ),
    ).toEqual(["not-a-step:p68-original:root"]);
  });

  it("rejects a duplicate key", () => {
    expect(
      roadmapStarterIssues(
        file([{ slug: "p68-original", steps: ["a", "b", "b"] }]),
        fixture,
      ),
    ).toEqual(["duplicate-step:p68-original:b", "out-of-order:p68-original"]);
  });

  it(`rejects fewer than ${ROADMAP_STARTER_MIN_STEPS} or more than ${ROADMAP_STARTER_MAX_STEPS} steps`, () => {
    expect(
      roadmapStarterIssues(
        file([{ slug: "p68-original", steps: ["a", "b"] }]),
        fixture,
      ),
    ).toEqual(["step-count:p68-original:2"]);
    expect(
      roadmapStarterIssues(
        file([
          {
            slug: "p68-original",
            steps: ["a", "b", "c", "d", "e", "f", "g", "h", "i"],
          },
        ]),
        fixture,
      ),
    ).toContain("step-count:p68-original:9");
  });

  it("rejects steps out of full-path order", () => {
    expect(
      roadmapStarterIssues(
        file([{ slug: "p68-original", steps: ["c", "a", "b"] }]),
        fixture,
      ),
    ).toEqual(["out-of-order:p68-original"]);
  });

  it("rejects a weak step", () => {
    expect(
      roadmapStarterIssues(
        file([{ slug: "p68-original", steps: ["a", "weak", "e"] }]),
        fixture,
      ),
    ).toEqual(["weak-step:p68-original:weak", "few-targets:p68-original:weak"]);
  });

  it("rejects a pick above half of the roadmap's hours", () => {
    // 15 steps of 4 hours: 60 in all, so at most 30 (7 steps is 28, 8 is 32).
    expect(
      roadmapStarterIssues(
        file([
          {
            slug: "p68-original",
            steps: ["a", "b", "c", "d", "e", "f", "g", "h"],
          },
        ]),
        fixture,
      ),
    ).toEqual(["hours-cap:p68-original:32/60"]);
  });

  it("rejects a roadmap or role-page slug that takes the path picker's `start`", () => {
    const reserved = {
      ...fixture,
      roadmaps: [{ ...fixture.roadmaps[0], slug: "start" }],
    } as RoadmapSeedFile;
    expect(roadmapStarterIssues(file([]), reserved)).toEqual([
      "reserved-slug:roadmap:start",
    ]);
    expect(
      roadmapStarterIssues(file([]), fixture, ["backend", "start"]),
    ).toEqual(["reserved-slug:role-page:start"]);
  });

  it("throws a coded error for a bad file and for a schema failure", () => {
    expect(() =>
      validateRoadmapStarter(
        file([{ slug: "p68-derived", steps: ["x", "y", "z"] }]),
        fixture,
      ),
    ).toThrow(/^roadmap-starter-invalid\nnot-original:p68-derived$/);
    expect(() => validateRoadmapStarter({ version: 2 }, fixture)).toThrow(
      /^roadmap-starter-invalid\nschema$/,
    );
  });
});
