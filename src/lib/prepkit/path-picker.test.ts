import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import {
  PATH_EXPERIENCE,
  PATH_FOCUS,
  PATH_HOURS_PER_WEEK,
  type PathAnswers,
  type PathRoadmap,
  parsePathParams,
  pathPickerRoles,
  pickPath,
} from "./path-picker";

/**
 * Prompt 68: the path picker scorer. The fixture mirrors the shape of the
 * approved roadmap index measured on 2026-12-13 (15 PrepKit-written
 * roadmaps with starter tracks, 3 derived ones without), but the numbers
 * are synthetic so the tests do not pin catalog counts.
 */
const original = (
  slug: string,
  roleId: string,
  topicId: string | null,
  steps: number,
  hours: number,
  starterSteps: number,
  starterHours: number,
  href = `/roadmaps/${slug}`,
): PathRoadmap => ({
  slug,
  title: `Title ${slug}`,
  href,
  roleId,
  topicId,
  origin: "original",
  rolePage: href !== `/roadmaps/${slug}`,
  stepCount: steps,
  starterStepCount: starterSteps,
  stepEffortHours: hours,
  starterEffortHours: starterHours,
});
const derived = (
  slug: string,
  roleId: string,
  steps: number,
  href = `/roadmaps/${slug}`,
): PathRoadmap => ({
  slug,
  title: `Title ${slug}`,
  href,
  roleId,
  topicId: null,
  origin: "derived",
  rolePage: href !== `/roadmaps/${slug}`,
  stepCount: steps,
  starterStepCount: 0,
  stepEffortHours: null,
  starterEffortHours: null,
});

const index: PathRoadmap[] = [
  original(
    "ai-engineer-interview-prep",
    "ai-engineer",
    "llm",
    30,
    129,
    7,
    29,
    "/roadmaps/ai-engineer",
  ),
  original(
    "backend-interview-prep",
    "backend-engineer",
    null,
    10,
    42,
    4,
    17,
    "/roadmaps/backend",
  ),
  original(
    "behavioral-star-interviews",
    "software-engineer",
    "behavioral",
    8,
    15,
    3,
    7,
  ),
  original(
    "devops-engineer-interview-prep",
    "devops-engineer",
    null,
    9,
    36,
    4,
    17,
    "/roadmaps/devops",
  ),
  original(
    "engineering-manager-interview-prep",
    "engineering-manager",
    null,
    9,
    22,
    4,
    10,
    "/roadmaps/engineering-manager",
  ),
  original(
    "forward-deployed-engineer-interview-prep",
    "forward-deployed-engineer",
    "forward-deployed-engineering",
    30,
    136,
    6,
    29,
    "/roadmaps/forward-deployed-engineer",
  ),
  original(
    "frontend-interview-prep",
    "frontend-engineer",
    null,
    11,
    41,
    5,
    18,
    "/roadmaps/frontend",
  ),
  original(
    "full-stack-interview-prep",
    "full-stack-engineer",
    null,
    10,
    48,
    5,
    23,
  ),
  original(
    "ml-engineer-interview-prep",
    "ml-engineer",
    null,
    10,
    42,
    4,
    19,
    "/roadmaps/ml-engineer",
  ),
  original(
    "mobile-engineer-interview-prep",
    "mobile-engineer",
    null,
    9,
    40,
    4,
    17,
    "/roadmaps/mobile",
  ),
  original(
    "security-engineer-interview-prep",
    "security-engineer",
    null,
    11,
    40,
    5,
    20,
    "/roadmaps/security-engineer",
  ),
  original(
    "sql-interview-prep",
    "data-engineer",
    "sql",
    9,
    29,
    4,
    12,
    "/roadmaps/data-engineer",
  ),
  original(
    "sre-interview-prep",
    "site-reliability-engineer",
    null,
    10,
    45,
    5,
    21,
    "/roadmaps/sre",
  ),
  original(
    "system-design-deep-dive",
    "software-engineer",
    "system-design",
    11,
    40,
    5,
    13,
  ),
  original(
    "system-design-fundamentals",
    "backend-engineer",
    "system-design",
    10,
    43,
    5,
    18,
  ),
  derived("cloud-data-engineering-roadmap", "data-engineer", 201),
  derived(
    "coding-interview-university-study-plan",
    "software-engineer",
    30,
    "/roadmaps/software-engineer",
  ),
  derived("data-engineering-roadmap", "data-engineer", 171),
];

const answers = (overrides: Partial<PathAnswers> = {}): PathAnswers => ({
  role: "backend-engineer",
  experience: "some",
  hoursPerWeek: 6,
  focus: "role-skills",
  ...overrides,
});

describe("prompt 68 path picker scorer", () => {
  it("offers exactly the roles that have an approved roadmap", () => {
    expect(pathPickerRoles(index)).toEqual([
      "ai-engineer",
      "backend-engineer",
      "data-engineer",
      "devops-engineer",
      "engineering-manager",
      "forward-deployed-engineer",
      "frontend-engineer",
      "full-stack-engineer",
      "ml-engineer",
      "mobile-engineer",
      "security-engineer",
      "site-reliability-engineer",
      "software-engineer",
    ]);
  });

  // Every role with "role-skills": its own general roadmap first.
  it.each([
    ["ai-engineer", "ai-engineer-interview-prep", "roleAndFocus"],
    ["backend-engineer", "backend-interview-prep", "roleAndFocus"],
    ["data-engineer", "sql-interview-prep", "roleAndFocus"],
    ["devops-engineer", "devops-engineer-interview-prep", "roleAndFocus"],
    [
      "engineering-manager",
      "engineering-manager-interview-prep",
      "roleAndFocus",
    ],
    [
      "forward-deployed-engineer",
      "forward-deployed-engineer-interview-prep",
      "roleAndFocus",
    ],
    ["frontend-engineer", "frontend-interview-prep", "roleAndFocus"],
    ["full-stack-engineer", "full-stack-interview-prep", "roleAndFocus"],
    ["ml-engineer", "ml-engineer-interview-prep", "roleAndFocus"],
    ["mobile-engineer", "mobile-engineer-interview-prep", "roleAndFocus"],
    ["security-engineer", "security-engineer-interview-prep", "roleAndFocus"],
    ["site-reliability-engineer", "sre-interview-prep", "roleAndFocus"],
    [
      "software-engineer",
      "coding-interview-university-study-plan",
      "roleAndFocus",
    ],
  ])("role %s suggests %s (%s)", (role, slug, reason) => {
    const result = pickPath(answers({ role }), index);
    expect(result?.primary).toMatchObject({ slug, reason });
    // Alternates only ever match the role or the focus.
    for (const alternate of result?.alternates ?? [])
      expect(["role", "focus", "roleAndFocus"]).toContain(alternate.reason);
    expect(result?.alternates.length).toBeLessThanOrEqual(2);
  });

  it.each([
    ["system-design", "system-design-fundamentals", "roleAndFocus"],
    ["behavioral", "backend-interview-prep", "role"],
    ["coding", "backend-interview-prep", "roleAndFocus"],
    ["role-skills", "backend-interview-prep", "roleAndFocus"],
  ] as const)(
    "focus %s for a backend engineer suggests %s",
    (focus, slug, reason) => {
      expect(pickPath(answers({ focus }), index)?.primary).toMatchObject({
        slug,
        reason,
      });
    },
  );

  it("offers the dedicated focus roadmap from another role as a second start (prompt 70 P2-5)", () => {
    const result = pickPath(answers({ focus: "behavioral" }), index);
    expect(result?.focusPick?.slug).toBe("behavioral-star-interviews");
    expect(result?.focusPick?.reason).toBe("focus");
    expect(result?.alternates.map((item) => item.slug)).not.toContain(
      "behavioral-star-interviews",
    );
  });

  it.each(PATH_EXPERIENCE)(
    "experience %s decides the starter path and estimate",
    (experience) => {
      const result = pickPath(answers({ experience }), index);
      const primary = result?.primary;
      if (experience === "new")
        // 17 starter hours at 6 a week.
        expect(primary).toMatchObject({
          starter: true,
          steps: 4,
          hours: 17,
          weeks: 3,
        });
      // 42 full hours at 6 a week.
      else if (experience === "some")
        expect(primary).toMatchObject({
          starter: false,
          scope: "full",
          steps: 10,
          hours: 42,
          weeks: 7,
        });
      // Prompt 70 P2-5: the 6 steps after the starter path, 42 - 17 hours.
      else
        expect(primary).toMatchObject({
          starter: false,
          scope: "afterStarter",
          startStep: 5,
          steps: 6,
          hours: 25,
          weeks: 5,
        });
    },
  );

  it.each(PATH_HOURS_PER_WEEK)(
    "computes weeks as ceil(hours / %i)",
    (hoursPerWeek) => {
      const result = pickPath(answers({ hoursPerWeek }), index);
      expect(result?.primary.weeks).toBe(Math.ceil(42 / hoursPerWeek));
    },
  );

  it("prefers the deeper roadmap for an experienced candidate on a tie", () => {
    // Software engineer + system design: deep dive (topic match) over the rest.
    expect(
      pickPath(
        answers({
          role: "software-engineer",
          focus: "system-design",
          experience: "experienced",
        }),
        index,
      )?.primary.slug,
    ).toBe("system-design-deep-dive");
  });

  it("never suggests a starter path when the only role roadmap is derived", () => {
    const only = [
      derived(
        "coding-interview-university-study-plan",
        "software-engineer",
        30,
      ),
    ];
    const result = pickPath(
      answers({
        role: "software-engineer",
        experience: "new",
        focus: "coding",
      }),
      only,
    );
    expect(result?.primary).toMatchObject({
      slug: "coding-interview-university-study-plan",
      starter: false,
      steps: 30,
      hours: null,
      weeks: null,
    });
  });

  it("breaks ties by slug, deterministically", () => {
    const twins = [
      original("b-twin", "backend-engineer", null, 5, 10, 0, 0),
      original("a-twin", "backend-engineer", null, 5, 10, 0, 0),
    ];
    const first = pickPath(answers(), twins);
    expect(first?.primary.slug).toBe("a-twin");
    expect(first?.alternates.map((item) => item.slug)).toEqual(["b-twin"]);
    expect(pickPath(answers(), [...twins].reverse())).toEqual(first);
  });

  it.each([
    ["no answers", null],
    ["an unknown role", { ...answers(), role: "astronaut" }],
    ["an unknown experience", { ...answers(), experience: "expert" }],
    ["an unknown weekly time", { ...answers(), hoursPerWeek: 7 }],
    ["an unknown focus", { ...answers(), focus: "trivia" }],
    ["a missing field", { role: "backend-engineer", experience: "new" }],
  ])("returns null for %s without throwing", (_label, input) => {
    expect(pickPath(input as never, index)).toBeNull();
  });

  it("returns null when no roadmap matches", () => {
    expect(pickPath(answers(), [])).toBeNull();
  });

  it("covers every focus value", () => {
    for (const focus of PATH_FOCUS)
      expect(pickPath(answers({ focus }), index)).not.toBeNull();
  });
});

describe("prompt 68 path picker parameters", () => {
  const roles = pathPickerRoles(index);

  it("reads no parameter as the empty form", () => {
    expect(parsePathParams({}, roles)).toEqual({ state: "empty" });
  });

  it("accepts a complete valid answer set", () => {
    expect(
      parsePathParams(
        {
          role: "backend-engineer",
          experience: "new",
          hours: "10",
          focus: "coding",
        },
        roles,
      ),
    ).toEqual({
      state: "valid",
      answers: {
        role: "backend-engineer",
        experience: "new",
        hoursPerWeek: 10,
        focus: "coding",
      },
    });
  });

  it("names the invalid fields, keeps the valid ones and never echoes values", () => {
    const parsed = parsePathParams(
      {
        role: "<script>",
        experience: "new",
        hours: ["6", "10"],
        focus: undefined,
      },
      roles,
    );
    expect(parsed).toEqual({
      state: "invalid",
      invalid: ["role", "hours", "focus"],
      values: { experience: "new" },
    });
    expect(JSON.stringify(parsed)).not.toContain("script");
    expect(
      parsePathParams(
        {
          role: "backend-engineer",
          experience: "some",
          hours: "06",
          focus: "coding",
        },
        roles,
      ),
    ).toMatchObject({ state: "invalid", invalid: ["hours"] });
  });
});

describe("answer matrix on the reviewed roadmap seeds (prompt 70 P2-5)", () => {
  type SeedNode = {
    key: string;
    parentKey: string | null;
    effortHours?: number | null;
  };
  type SeedRoadmap = {
    slug: string;
    title: string;
    roleId: string;
    topicId: string | null;
    origin: "original" | "derived";
    nodes: SeedNode[];
  };
  const read = (file: string) =>
    JSON.parse(readFileSync(`data/prepkit-seed/${file}`, "utf8")).roadmaps;
  const starters = new Map<string, string[]>(
    (read("roadmap-starter.json") as { slug: string; steps: string[] }[]).map(
      (item) => [item.slug, item.steps],
    ),
  );
  const sum = (nodes: SeedNode[]) =>
    nodes.every((node) => typeof node.effortHours === "number")
      ? nodes.reduce((total, node) => total + (node.effortHours ?? 0), 0)
      : null;
  const index: PathRoadmap[] = (
    read("roadmap-definitions.json") as SeedRoadmap[]
  )
    .map((roadmap) => {
      const steps = roadmap.nodes.filter((node) => node.parentKey);
      const starter = steps.filter((node) =>
        starters.get(roadmap.slug)?.includes(node.key),
      );
      return {
        slug: roadmap.slug,
        title: roadmap.title,
        href: `/roadmaps/${roadmap.slug}`,
        roleId: roadmap.roleId,
        topicId: roadmap.topicId,
        origin: roadmap.origin,
        rolePage: false,
        stepCount: steps.length,
        starterStepCount: starter.length,
        stepEffortHours: sum(steps),
        starterEffortHours: starter.length ? sum(starter) : null,
      };
    })
    .filter((roadmap) => roadmap.stepCount > 0);
  const roles = pathPickerRoles(index);
  const pick = (answers: PathAnswers) => pickPath(answers, index);
  const key = (answers: PathAnswers) => JSON.stringify(pick(answers));

  it("has the seed roadmaps it reasons about", () => {
    expect(roles.length).toBeGreaterThan(5);
    expect(index.some((roadmap) => roadmap.topicId === "system-design")).toBe(
      true,
    );
    expect(index.some((roadmap) => roadmap.topicId === "behavioral")).toBe(
      true,
    );
  });

  it("changes the result for every question, in every combination", () => {
    const silent: string[] = [];
    for (const role of roles)
      for (const experience of PATH_EXPERIENCE)
        for (const hoursPerWeek of PATH_HOURS_PER_WEEK)
          for (const focus of PATH_FOCUS) {
            const base = { role, experience, hoursPerWeek, focus };
            const variants = {
              experience: PATH_EXPERIENCE.map((value) =>
                key({ ...base, experience: value }),
              ),
              hours: PATH_HOURS_PER_WEEK.map((value) =>
                key({ ...base, hoursPerWeek: value }),
              ),
              focus: PATH_FOCUS.map((value) => key({ ...base, focus: value })),
            };
            for (const [question, results] of Object.entries(variants))
              if (new Set(results).size < 2)
                silent.push(`${question} @ ${JSON.stringify(base)}`);
          }
    expect(silent).toEqual([]);
  });

  it("gives each experience its own part of a roadmap with a starter path", () => {
    for (const role of roles) {
      const scopes = PATH_EXPERIENCE.map(
        (experience) =>
          pick({ role, experience, hoursPerWeek: 6, focus: "role-skills" })
            ?.primary,
      );
      const [fresh, some, most] = scopes;
      if (!fresh || !some || !most) continue;
      if (some.origin === "original" && fresh.scope === "starter") {
        expect(most.scope).toBe("afterStarter");
        expect(most.startStep).toBe(fresh.steps + 1);
        expect(most.steps).toBe(some.steps - fresh.steps);
        if (some.hours !== null && fresh.hours !== null)
          expect(most.hours).toBe(some.hours - fresh.hours);
      }
    }
  });

  it("adds the dedicated roadmap for system design and behavioral, for every role", () => {
    for (const role of roles)
      for (const focus of ["system-design", "behavioral"] as const) {
        const result = pick({
          role,
          experience: "some",
          hoursPerWeek: 6,
          focus,
        });
        const dedicated = result?.focusPick ?? result?.primary;
        expect(
          index.find((roadmap) => roadmap.slug === dedicated?.slug)?.topicId,
          `${role} ${focus}`,
        ).toBe(focus);
      }
  });
});
