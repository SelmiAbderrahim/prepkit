import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import {
  matchStoredNodes,
  verifyRoadmapSeedFile,
} from "../../../scripts/prepkit-seed/roadmaps";
import { INGESTION_SOURCES } from "./ingestion";
import {
  type RoadmapSeedDefinition,
  carryForwardIssues,
  nodeValueIssues,
  resolveRoadmapSeed,
  roadmapSeedFile,
  treeIssues,
  validateRoadmapSeed,
} from "./roadmap-seed";

const file = JSON.parse(
  readFileSync("data/prepkit-seed/roadmap-definitions.json", "utf8"),
);
const PINNED =
  "data/prepkit-seed/repository-recordings/tech-interview-handbook/e1d28e8886c0b6ff3e50da991ce0e895134ddc59/files/apps/website/contents/_components/QuestionGroups.json";
const weekly = Object.values(
  JSON.parse(readFileSync(PINNED, "utf8")) as Record<
    string,
    Array<{ slug: string }>
  >,
)
  .flat()
  .map((question) => question.slug);
const approvedRecords = JSON.parse(
  readFileSync("data/prepkit-seed/approved.json", "utf8"),
) as Array<{
  data: {
    slug: string;
    sourceRepo: string;
    license?: string;
    attribution?: { section?: string };
  };
}>;
const approvedListings = new Set(approvedRecords.map((row) => row.data.slug));

function definition(
  overrides: Partial<RoadmapSeedDefinition> = {},
): RoadmapSeedDefinition {
  return {
    slug: "synthetic-path",
    title: "Synthetic path",
    description: "A synthetic seed definition.",
    roleId: "software-engineer",
    topicId: null,
    origin: "original",
    selection: { mode: "minimum-nodes", minimumResolvedNodes: 2 },
    nodes: [
      {
        key: "root",
        parentKey: null,
        title: "Root",
        directAnswer: "Start.",
        position: 0,
        targets: [],
      },
      {
        key: "a",
        parentKey: "root",
        title: "A",
        directAnswer: "Step A.",
        position: 0,
        targets: [{ kind: "listing", slug: "listing-a" }],
      },
      {
        key: "b",
        parentKey: "root",
        title: "B",
        directAnswer: "Step B.",
        position: 1,
        targets: [{ kind: "question", slug: "question-b" }],
      },
      {
        key: "c",
        parentKey: "root",
        title: "C",
        directAnswer: "Step C.",
        position: 2,
        targets: [{ kind: "listing", slug: "missing" }],
      },
    ],
    ...overrides,
  };
}

const lookup = {
  listings: new Map([["listing-a", "00000000-0000-4000-8000-00000000000a"]]),
  questions: new Map([["question-b", "00000000-0000-4000-8000-00000000000b"]]),
};

const outcomeLocales = {
  es: "Explica el resultado de aprendizaje revisado.",
  fr: "Explique le résultat d'apprentissage validé.",
  de: "Erkläre das geprüfte Lernziel dieses Schritts.",
  ar: "اشرح نتيجة التعلم التي تمت مراجعتها لهذه الخطوة.",
  ru: "Объясните проверенную учебную цель этого шага.",
  zh: "说明这个步骤经过审核的学习目标。",
  ja: "この手順で確認済みの学習目標を説明する。",
};

function valuedDefinition(
  overrides: Partial<RoadmapSeedDefinition> = {},
): RoadmapSeedDefinition {
  const base = definition();
  return {
    ...base,
    revision: 2,
    nodes: base.nodes.map((node) => ({
      ...node,
      learningOutcome: `Explain the reviewed outcome for ${node.key}.`,
      learningOutcomeLocales: outcomeLocales,
      effortHours: 2,
      ...(node.targets.length < 2
        ? {
            support: {
              level: "weak" as const,
              reason:
                "The reviewed catalog has fewer than two relevant records.",
            },
          }
        : {}),
    })),
    ...overrides,
  };
}

describe("roadmap seed definitions file", () => {
  it("validates the reviewed definitions with every tree invariant", () => {
    const parsed = validateRoadmapSeed(file);
    expect(parsed.roadmaps.map((roadmap) => roadmap.slug)).toEqual([
      "grind-75-by-topic",
      "system-design-fundamentals",
      "behavioral-star-interviews",
      "frontend-interview-prep",
      "backend-interview-prep",
      "ml-engineer-interview-prep",
      // 3x prompt 10: eight new original roadmaps after the carried six.
      "mobile-engineer-interview-prep",
      "devops-engineer-interview-prep",
      "sre-interview-prep",
      "security-engineer-interview-prep",
      "engineering-manager-interview-prep",
      "full-stack-interview-prep",
      "system-design-deep-dive",
      "sql-interview-prep",
      // Prompt 65: the PrepKit-written Forward Deployed Engineer roadmap.
      "forward-deployed-engineer-interview-prep",
      // Prompt 67 A.2: the PrepKit-written AI engineer roadmap.
      "ai-engineer-interview-prep",
    ]);
    for (const roadmap of parsed.roadmaps) {
      expect(treeIssues(roadmap.nodes)).toEqual([]);
      expect(roadmap.nodes.length).toBeGreaterThanOrEqual(8);
      // Never collide with the three repository-derived roadmaps.
      expect([
        "data-engineering-roadmap",
        "cloud-data-engineering-roadmap",
        "coding-interview-university-study-plan",
      ]).not.toContain(roadmap.slug);
    }
  });

  it("targets only approved repository listings and no dash-heavy prose", () => {
    for (const roadmap of validateRoadmapSeed(file).roadmaps) {
      for (const node of roadmap.nodes) {
        for (const target of node.targets)
          if (target.kind === "listing")
            expect(approvedListings.has(target.slug), target.slug).toBe(true);
        expect(node.directAnswer).not.toMatch(/[–—]/);
      }
      expect(roadmap.description).not.toMatch(/[–—]/);
    }
  });

  it("keeps roadmap.sh and NeetCode trees out while retained share-alike records stay labeled", () => {
    const derivedLicenses: string[] = [];
    for (const roadmap of validateRoadmapSeed(file).roadmaps) {
      expect(roadmap.provenance?.sourceId ?? "").not.toMatch(
        /developer-roadmap|roadmap\.sh|neetcode/i,
      );
      expect(JSON.stringify(roadmap.nodes)).not.toMatch(
        /roadmap\.sh|neetcode\.io/i,
      );
      if (roadmap.origin === "derived") {
        derivedLicenses.push(roadmap.provenance!.license);
        expect(roadmap.provenance?.license).toBe(
          (INGESTION_SOURCES as Record<string, { licenseId: string }>)[
            roadmap.provenance!.sourceId
          ]?.licenseId,
        );
        expect(roadmap.provenance?.modificationNote).toMatch(/PrepKit/);
      }
    }
    expect(derivedLicenses).toEqual(["mit"]);
    const retainedShareAlike = approvedRecords.filter(
      (record) => record.data.license === "cc-by-sa-4.0",
    );
    expect(retainedShareAlike.length).toBeGreaterThan(0);
    for (const record of retainedShareAlike)
      expect(record.data.attribution?.section, record.data.slug).toBe(
        "share-alike",
      );
  });

  it("gives every node reviewed outcome, effort, locales, and either two targets or a weak-support report", () => {
    const parsed = validateRoadmapSeed(file);
    const weak = parsed.roadmaps.flatMap((roadmap) =>
      roadmap.nodes.flatMap((node) =>
        node.support ? [`${roadmap.slug}/${node.key}`] : [],
      ),
    );
    expect(parsed.roadmaps.flatMap((roadmap) => roadmap.nodes)).toHaveLength(
      // Prompt 67 adds the 41-node AI engineer roadmap.
      236,
    );
    for (const roadmap of parsed.roadmaps)
      for (const node of roadmap.nodes)
        expect(nodeValueIssues(node)).toEqual([]);
    expect(weak).toEqual([
      "behavioral-star-interviews/introduction",
      "ml-engineer-interview-prep/experiments",
      // Content-depth 2026-12-10: its TLS target failed the link recheck.
      "security-engineer-interview-prep/fundamentals",
      "engineering-manager-interview-prep/growth",
      // Prompt 67 A.2: no approved listing teaches these AI steps in depth.
      "ai-engineer-interview-prep/prompting-structured",
      "ai-engineer-interview-prep/retrieval-debugging",
      "ai-engineer-interview-prep/evaluation-judges",
      "ai-engineer-interview-prep/agents-multi",
    ]);
  });

  it("derives Grind 75 from the pinned file: same 75 slugs, regrouped order", () => {
    const grind = validateRoadmapSeed(file).roadmaps.find(
      (roadmap) => roadmap.slug === "grind-75-by-topic",
    );
    expect(grind?.origin).toBe("derived");
    expect(grind?.selection).toEqual({ mode: "all-targets" });
    const source = INGESTION_SOURCES["tech-interview-handbook"];
    expect(grind?.provenance).toMatchObject({
      sourceId: "tech-interview-handbook",
      sourceCommit: source.pinnedCommit,
      sourcePath: source.fetchPaths[0],
      license: source.licenseId,
      collection: { listMembership: "grind_75", size: 75 },
    });
    expect(grind?.provenance?.modificationNote).toMatch(/not copied/);
    const slugs = (grind?.nodes ?? []).flatMap((node) =>
      node.targets.filter((t) => t.kind === "question").map((t) => t.slug),
    );
    expect(weekly).toHaveLength(75);
    expect(slugs).toHaveLength(75);
    expect([...slugs].sort()).toEqual([...weekly].sort());
    expect(slugs).not.toEqual(weekly);
  });
});

describe("roadmapSeedFile invariants", () => {
  const wrap = (roadmaps: unknown[]) => ({
    version: 1,
    reviewedAt: "2026-10-02T00:00:00.000Z",
    roadmaps,
  });
  it.each([
    [
      "two roots",
      definition({
        nodes: [
          ...definition().nodes,
          {
            key: "x",
            parentKey: null,
            title: "X",
            directAnswer: "x",
            position: 1,
            targets: [],
          },
        ],
      }),
      "root-count",
    ],
    [
      "unknown parent",
      definition({
        nodes: [
          ...definition().nodes,
          {
            key: "x",
            parentKey: "nope",
            title: "X",
            directAnswer: "x",
            position: 9,
            targets: [],
          },
        ],
      }),
      "unknown-parent:x",
    ],
    [
      "duplicate sibling position",
      definition({
        nodes: definition().nodes.map((node) =>
          node.key === "b" ? { ...node, position: 0 } : node,
        ),
      }),
      "duplicate-sibling-position",
    ],
    [
      "duplicate key",
      definition({
        nodes: [
          ...definition().nodes,
          { ...definition().nodes[1], position: 7 },
        ].filter(Boolean) as RoadmapSeedDefinition["nodes"],
      }),
      "duplicate-node-key",
    ],
    [
      "derived without provenance",
      definition({ origin: "derived", selection: { mode: "all-targets" } }),
      "provenance-origin",
    ],
  ])("rejects %s", (_name, value, message) => {
    const result = roadmapSeedFile.safeParse(wrap([value]));
    expect(result.success).toBe(false);
    expect(JSON.stringify(result.error?.issues)).toContain(message);
  });

  it("rejects cycles, duplicate slugs, reserved slugs and unknown registry ids", () => {
    expect(
      treeIssues([
        {
          key: "root",
          parentKey: null,
          title: "R",
          directAnswer: "r",
          position: 0,
          targets: [],
        },
        {
          key: "a",
          parentKey: "b",
          title: "A",
          directAnswer: "a",
          position: 0,
          targets: [],
        },
        {
          key: "b",
          parentKey: "a",
          title: "B",
          directAnswer: "b",
          position: 0,
          targets: [],
        },
      ]),
    ).toEqual(expect.arrayContaining(["cycle:a", "cycle:b"]));
    expect(
      roadmapSeedFile.safeParse(wrap([definition(), definition()])).success,
    ).toBe(false);
    expect(
      roadmapSeedFile.safeParse(wrap([definition({ slug: "roadmap" })]))
        .success,
    ).toBe(false);
    expect(
      roadmapSeedFile.safeParse(
        wrap([{ ...definition(), roleId: "astronaut" }]),
      ).success,
    ).toBe(false);
  });

  it.each([
    ["missing outcome", { learningOutcome: undefined }, "missing-outcome:root"],
    [
      "missing locales",
      { learningOutcomeLocales: undefined },
      "missing-outcome-locales:root",
    ],
    ["missing effort", { effortHours: undefined }, "missing-effort:root"],
    ["missing weak note", { support: undefined }, "unsupported-node:root"],
    [
      "needless weak note",
      {
        targets: [
          { kind: "listing" as const, slug: "listing-a" },
          { kind: "question" as const, slug: "question-b" },
        ],
      },
      "needless-support-note:root",
    ],
  ])("reports the revision-2 issue for %s", (_name, patch, issue) => {
    const roadmap = valuedDefinition();
    const node = { ...roadmap.nodes[0]!, ...patch };
    expect(nodeValueIssues(node)).toContain(issue);
  });

  it("rejects revision fields in format 1 and locales without an English outcome", () => {
    const revisionInV1 = roadmapSeedFile.safeParse({
      ...wrap([definition({ revision: 2 })]),
    });
    expect(JSON.stringify(revisionInV1.error?.issues)).toContain(
      "revision-needs-v2",
    );
    const localesWithoutEnglish = roadmapSeedFile.safeParse({
      version: 2,
      reviewedAt: "2026-10-05T00:00:00.000Z",
      roadmaps: [
        definition({
          nodes: definition().nodes.map((node, index) =>
            index === 0
              ? { ...node, learningOutcomeLocales: outcomeLocales }
              : node,
          ),
        }),
      ],
    });
    expect(JSON.stringify(localesWithoutEnglish.error?.issues)).toContain(
      "locales-need-outcome",
    );
  });

  it("reports every carry-forward break and requires a revision bump", () => {
    const before = validateRoadmapSeed(wrap([definition()]));
    const cases: Array<[string, (roadmap: RoadmapSeedDefinition) => void]> = [
      [
        "changed-title:synthetic-path",
        (roadmap) => {
          roadmap.title = "Changed";
        },
      ],
      [
        "changed-description:synthetic-path",
        (roadmap) => {
          roadmap.description = "Changed description";
        },
      ],
      [
        "changed-roleId:synthetic-path",
        (roadmap) => {
          roadmap.roleId = "backend-engineer";
        },
      ],
      [
        "changed-topicId:synthetic-path",
        (roadmap) => {
          roadmap.topicId = "arrays";
        },
      ],
      [
        "changed-selection:synthetic-path",
        (roadmap) => {
          roadmap.selection = {
            mode: "minimum-nodes",
            minimumResolvedNodes: 3,
          };
        },
      ],
      [
        "changed-node-parentKey:synthetic-path:a",
        (roadmap) => {
          roadmap.nodes[1]!.parentKey = "b";
        },
      ],
      [
        "changed-node-title:synthetic-path:a",
        (roadmap) => {
          roadmap.nodes[1]!.title = "Changed A";
        },
      ],
      [
        "changed-node-position:synthetic-path:a",
        (roadmap) => {
          roadmap.nodes[1]!.position = 8;
        },
      ],
      [
        "changed-node-directAnswer:synthetic-path:a",
        (roadmap) => {
          roadmap.nodes[1]!.directAnswer = "Changed answer.";
        },
      ],
      [
        "changed-targets:synthetic-path:a",
        (roadmap) => {
          roadmap.nodes[1]!.targets = [];
        },
      ],
    ];
    for (const [expected, mutate] of cases) {
      const roadmap = structuredClone(definition());
      mutate(roadmap);
      const next = validateRoadmapSeed({
        version: 2,
        reviewedAt: "2026-10-05T00:00:00.000Z",
        roadmaps: [roadmap],
      });
      expect(carryForwardIssues(before, next), expected).toContain(expected);
    }
    const withExtra = structuredClone(definition());
    withExtra.nodes.push({
      key: "extra",
      parentKey: "root",
      title: "Extra",
      directAnswer: "Extra step.",
      position: 3,
      targets: [],
    });
    expect(
      carryForwardIssues(
        before,
        validateRoadmapSeed({
          version: 2,
          reviewedAt: "2026-10-05T00:00:00.000Z",
          roadmaps: [withExtra],
        }),
      ),
    ).toContain("changed-tree:synthetic-path");

    const withoutNode = structuredClone(definition());
    withoutNode.nodes = withoutNode.nodes.filter((node) => node.key !== "c");
    expect(
      carryForwardIssues(
        before,
        validateRoadmapSeed({
          version: 2,
          reviewedAt: "2026-10-05T00:00:00.000Z",
          roadmaps: [withoutNode],
        }),
      ),
    ).toEqual(
      expect.arrayContaining([
        "changed-tree:synthetic-path",
        "changed-tree:synthetic-path:c",
      ]),
    );

    const derivedBefore = validateRoadmapSeed(
      wrap([
        definition({
          origin: "derived",
          selection: { mode: "all-targets" },
          provenance: {
            sourceId: "fixture-source",
            sourceCommit: "a".repeat(40),
            sourcePath: "fixture.json",
            license: "mit",
            modificationNote:
              "PrepKit created this deterministic provenance fixture.",
            collection: { listMembership: "fixture", size: 2 },
          },
        }),
      ]),
    );
    const changedProvenance = structuredClone(derivedBefore.roadmaps[0]!);
    changedProvenance.provenance!.modificationNote =
      "PrepKit changed this deterministic provenance fixture for testing.";
    expect(
      carryForwardIssues(
        derivedBefore,
        validateRoadmapSeed({
          version: 2,
          reviewedAt: "2026-10-05T00:00:00.000Z",
          roadmaps: [changedProvenance],
        }),
      ),
    ).toContain("changed-provenance:synthetic-path");
    expect(
      carryForwardIssues(before, {
        ...derivedBefore,
        roadmaps: [structuredClone(derivedBefore.roadmaps[0]!)],
      }),
    ).toContain("changed-origin:synthetic-path");

    const valuedBefore = validateRoadmapSeed({
      version: 2,
      reviewedAt: "2026-10-02T00:00:00.000Z",
      roadmaps: [valuedDefinition()],
    });
    const changedValues = structuredClone(valuedDefinition({ revision: 3 }));
    changedValues.nodes[1]!.learningOutcome = "Changed reviewed outcome.";
    changedValues.nodes[1]!.effortHours = 4;
    expect(
      carryForwardIssues(
        valuedBefore,
        validateRoadmapSeed({
          version: 2,
          reviewedAt: "2026-10-05T00:00:00.000Z",
          roadmaps: [changedValues],
        }),
      ),
    ).toEqual(
      expect.arrayContaining([
        "changed-node-learningOutcome:synthetic-path:a",
        "changed-node-effortHours:synthetic-path:a",
      ]),
    );
    const changed = structuredClone(valuedDefinition({ revision: 1 }));
    expect(
      carryForwardIssues(
        before,
        validateRoadmapSeed({
          version: 2,
          reviewedAt: "2026-10-05T00:00:00.000Z",
          roadmaps: [changed],
        }),
      ),
    ).toContain("revision-not-raised:synthetic-path");
    expect(
      carryForwardIssues(
        before,
        validateRoadmapSeed({
          version: 2,
          reviewedAt: "2026-10-05T00:00:00.000Z",
          roadmaps: [valuedDefinition()],
        }),
      ),
    ).not.toContain("revision-not-raised:synthetic-path");
    expect(
      carryForwardIssues(
        before,
        validateRoadmapSeed({
          version: 2,
          reviewedAt: "2026-10-05T00:00:00.000Z",
          roadmaps: [valuedDefinition({ slug: "replacement-path" })],
        }),
      ),
    ).toContain("dropped:synthetic-path");
  });

  it("lets only a withdrawn (no longer approved) listing target leave an old node", () => {
    const previous = definition({
      nodes: definition().nodes.map((node) =>
        node.key === "a"
          ? {
              ...node,
              targets: [
                { kind: "listing", slug: "listing-a" },
                { kind: "listing", slug: "retired" },
                { kind: "question", slug: "question-b" },
              ],
            }
          : node,
      ),
    });
    const before = validateRoadmapSeed(wrap([previous]));
    // The contract is pure; node value rules are covered elsewhere.
    const next = (
      targets: RoadmapSeedDefinition["nodes"][number]["targets"],
    ): ReturnType<typeof validateRoadmapSeed> => ({
      version: 2,
      reviewedAt: "2026-12-10T00:00:00.000Z",
      roadmaps: [
        {
          ...structuredClone(previous),
          revision: 2,
          nodes: previous.nodes.map((node) =>
            node.key === "a" ? { ...node, targets } : node,
          ),
        },
      ],
    });
    const withoutRetired = next([
      { kind: "listing", slug: "listing-a" },
      { kind: "question", slug: "question-b" },
      { kind: "listing", slug: "substitute" },
    ]);
    // Without the withdrawal the removal is a carry-forward break.
    expect(carryForwardIssues(before, withoutRetired)).toContain(
      "changed-targets:synthetic-path:a",
    );
    expect(
      carryForwardIssues(before, withoutRetired, new Set(["retired"])),
    ).toEqual([]);
    // Order of the remaining reviewed targets is still enforced.
    expect(
      carryForwardIssues(
        before,
        next([
          { kind: "question", slug: "question-b" },
          { kind: "listing", slug: "listing-a" },
        ]),
        new Set(["retired"]),
      ),
    ).toContain("changed-targets:synthetic-path:a");
    // An approved target cannot leave, even when another one is withdrawn.
    expect(
      carryForwardIssues(
        before,
        next([{ kind: "question", slug: "question-b" }]),
        new Set(["retired"]),
      ),
    ).toContain("changed-targets:synthetic-path:a");
    // A question slug in the set never withdraws a question target.
    expect(
      carryForwardIssues(
        before,
        next([
          { kind: "listing", slug: "listing-a" },
          { kind: "listing", slug: "retired" },
        ]),
        new Set(["question-b"]),
      ),
    ).toContain("changed-targets:synthetic-path:a");
    // The content change still needs a higher revision.
    const sameRevision = structuredClone(withoutRetired);
    delete sameRevision.roadmaps[0]!.revision;
    expect(
      carryForwardIssues(before, sameRevision, new Set(["retired"])),
    ).toContain("revision-not-raised:synthetic-path");
  });
});

describe("prompt 10 stored-tree and verifier contracts", () => {
  const stored = [
    {
      id: "root-id",
      parentId: null,
      title: "Root",
      position: 0,
      learningOutcome: null,
      learningOutcomeLocales: null,
      effortHours: null,
    },
    {
      id: "a-id",
      parentId: "root-id",
      title: "A",
      position: 0,
      learningOutcome: null,
      learningOutcomeLocales: null,
      effortHours: null,
    },
  ];

  it("matches existing node ids, reports absent definition nodes, and detects stored drift", () => {
    expect(matchStoredNodes(definition(), stored)).toMatchObject({
      notPresent: ["b", "c"],
      drift: false,
    });
    expect([...matchStoredNodes(definition(), stored).matched.keys()]).toEqual([
      "root",
      "a",
    ]);
    expect(
      matchStoredNodes(definition(), [
        ...stored,
        { ...stored[1]!, id: "extra-id", title: "Extra", position: 9 },
      ]).drift,
    ).toBe(true);
    expect(
      matchStoredNodes(definition(), [
        stored[0]!,
        { ...stored[1]!, title: "Edited A" },
      ]).drift,
    ).toBe(true);
  });

  it("verifies the checked-in seed and reports unknown public targets", async () => {
    const previous = JSON.parse(
      readFileSync(
        "data/prepkit-seed/roadmap-definitions.prompt61.json",
        "utf8",
      ),
    );
    const references = JSON.parse(
      readFileSync("data/prepkit-seed/question-references.json", "utf8"),
    ) as {
      questions: Array<{
        slug: string;
        resolution: string;
        roadmapNodes: Array<{ roadmapSlug: string; nodeKey: string }>;
      }>;
    };
    const catalog = {
      listings: approvedListings,
      questions: new Set(
        references.questions
          .filter((question) =>
            ["approved-baseline", "approve-under-decision"].includes(
              question.resolution,
            ),
          )
          .map((question) => question.slug),
      ),
    };
    const result = await verifyRoadmapSeedFile(file, previous, catalog);
    // OD-3X-03: D2 questions without a verified link stay staged, so their
    // Grind 75 node targets are reported as unknown public targets.
    const staged = references.questions
      .filter((question) => question.resolution === "staged-unverified-link")
      .flatMap((question) =>
        question.roadmapNodes.map(
          (node) => `${node.roadmapSlug}/${node.nodeKey}:${question.slug}`,
        ),
      );
    expect(staged).toHaveLength(22);
    expect(result).toMatchObject({
      passed: true,
      version: 2,
      carryForwardIssues: [],
    });
    // Other roadmaps that select the same staged questions are reported too.
    const stagedSlugs = new Set(staged.map((target) => target.split(":")[1]));
    expect(result.unknownTargets).toEqual(expect.arrayContaining(staged));
    expect(
      result.unknownTargets.every((target) =>
        stagedSlugs.has(target.split(":")[1]),
      ),
    ).toBe(true);
    expect(result.roadmaps).toHaveLength(16);
    expect(result.roadmaps.flatMap((roadmap) => roadmap.weakNodes)).toEqual([
      "introduction",
      "experiments",
      "fundamentals",
      "growth",
      "prompting-structured",
      "retrieval-debugging",
      "evaluation-judges",
      "agents-multi",
    ]);
    const missing = await verifyRoadmapSeedFile(file, previous, {
      ...catalog,
      listings: new Set(),
    });
    expect(missing.unknownTargets.length).toBeGreaterThan(0);
  });
});

describe("resolveRoadmapSeed", () => {
  it("keeps resolved targets, drops empty leaves and reports what is missing", () => {
    const result = resolveRoadmapSeed(definition(), lookup);
    expect(result).toMatchObject({
      create: true,
      reason: "ready",
      resolvedNodes: 2,
      totalTargets: 3,
      resolvedTargets: 2,
      unresolved: [{ nodeKey: "c", kind: "listing", slug: "missing" }],
      droppedNodes: ["c"],
    });
    expect(result.data?.status).toBe("approved");
    expect(result.data?.nodes.map((node) => node.key)).toEqual([
      "root",
      "a",
      "b",
    ]);
    expect(result.data?.nodes[2]?.resources).toEqual([
      {
        resourceType: "question",
        questionId: "00000000-0000-4000-8000-00000000000b",
      },
    ]);
  });

  it("skips below the minimum and when a named collection is incomplete", () => {
    expect(
      resolveRoadmapSeed(
        definition({
          selection: { mode: "minimum-nodes", minimumResolvedNodes: 3 },
        }),
        lookup,
      ),
    ).toMatchObject({ create: false, reason: "below-minimum", data: null });
    expect(
      resolveRoadmapSeed(definition({ selection: { mode: "all-targets" } }), {
        ...lookup,
      }),
    ).toMatchObject({ create: false, reason: "unresolved-targets" });
    expect(
      resolveRoadmapSeed(definition(), {
        listings: new Map(),
        questions: new Map(),
      }),
    ).toMatchObject({
      create: false,
      reason: "empty",
      droppedNodes: ["root", "a", "b", "c"],
    });
  });

  it("keeps a heading whose descendant survives", () => {
    const nested = definition({
      nodes: [
        ...definition().nodes,
        {
          key: "c1",
          parentKey: "c",
          title: "C1",
          directAnswer: "Nested.",
          position: 0,
          targets: [{ kind: "listing", slug: "listing-a" }],
        },
      ],
    });
    const result = resolveRoadmapSeed(nested, lookup);
    expect(result.droppedNodes).toEqual([]);
    expect(
      result.data?.nodes.find((node) => node.key === "c")?.resources,
    ).toEqual([]);
  });

  it("round-trips reviewed node advice and leaves unknown advice absent", () => {
    const reviewed = definition({
      nodes: definition().nodes.map((node, index) =>
        index === 0
          ? {
              ...node,
              learningOutcome: "Explain the sequence of this study path.",
              effortHours: 4,
            }
          : node,
      ),
    });
    const parsed = roadmapSeedFile.parse({
      version: 1,
      reviewedAt: "2026-10-03T12:00:00.000Z",
      roadmaps: [reviewed],
    });
    const result = resolveRoadmapSeed(parsed.roadmaps[0]!, lookup);
    expect(result.data?.nodes[0]).toMatchObject({
      learningOutcome: "Explain the sequence of this study path.",
      effortHours: 4,
    });
    expect(result.data?.nodes[1]).not.toHaveProperty("learningOutcome");
    expect(result.data?.nodes[1]).not.toHaveProperty("effortHours");
  });
});
