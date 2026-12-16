import { describe, expect, it } from "vitest";

import { derivedRoadmapEditorData, roadmapEditorData } from "./roadmap-editor";

const node = (key: string, parentKey: string | null, position = 0) => ({
  key,
  parentKey,
  title: `Node ${key}`,
  directAnswer: "A short answer.",
  position,
  resources: [],
});
const data = (nodes: unknown[]) => ({
  slug: "editor-path",
  title: "Editor path",
  description: "An original roadmap.",
  roleId: "backend-engineer",
  topicId: null,
  status: "pending",
  nodes,
});

describe("roadmap editor contract", () => {
  it("accepts one rooted tree with every resource shape", () => {
    const parsed = roadmapEditorData.parse(
      data([
        {
          ...node("root", null),
          resources: [
            {
              resourceType: "listing",
              listingId: "39000000-0000-4000-8000-000000000001",
            },
            {
              resourceType: "question",
              questionId: "39000000-0000-4000-8000-000000000002",
            },
            {
              resourceType: "external_link",
              externalUrl: "https://example.invalid/guide",
              externalTitle: "Guide",
              party: "Publisher",
              notice: "Linked, not copied.",
            },
          ],
        },
        node("a", "root", 0),
        node("b", "a", 0),
      ]),
    );
    expect(parsed.nodes).toHaveLength(3);
  });

  it.each([
    ["duplicate key", [node("root", null), node("root", "root", 1)]],
    [
      "duplicate id",
      [
        { ...node("root", null), id: "39000000-0000-4000-8000-000000000003" },
        {
          ...node("a", "root"),
          id: "39000000-0000-4000-8000-000000000003",
        },
      ],
    ],
    [
      "duplicate sibling position",
      [node("root", null), node("a", "root"), node("b", "root")],
    ],
    ["two roots", [node("root", null), node("other", null, 1)]],
    ["no root", [node("a", "b"), node("b", "a", 1)]],
    ["unknown parent", [node("root", null), node("a", "ghost")]],
    ["cycle", [node("root", null), node("a", "b"), node("b", "a", 1)]],
    ["empty tree", []],
  ])("rejects %s", (_label, nodes) => {
    expect(roadmapEditorData.safeParse(data(nodes)).success).toBe(false);
  });

  it("rejects credentialed links, retired status, and extra fields", () => {
    const link = {
      resourceType: "external_link",
      externalUrl: "https://user:pass@example.invalid/",
      externalTitle: "Guide",
      party: "Publisher",
      notice: "Notice",
    };
    expect(
      roadmapEditorData.safeParse(
        data([{ ...node("root", null), resources: [link] }]),
      ).success,
    ).toBe(false);
    expect(
      roadmapEditorData.safeParse({
        ...data([node("root", null)]),
        status: "retired",
      }).success,
    ).toBe(false);
    expect(
      roadmapEditorData.safeParse({ ...data([node("root", null)]), extra: 1 })
        .success,
    ).toBe(false);
  });

  it("limits derived edits to status and taxonomy", () => {
    expect(
      derivedRoadmapEditorData.safeParse({
        roleId: "backend-engineer",
        topicId: null,
        status: "approved",
      }).success,
    ).toBe(true);
    expect(
      derivedRoadmapEditorData.safeParse({
        roleId: "backend-engineer",
        topicId: null,
        status: "approved",
        title: "Renamed",
      }).success,
    ).toBe(false);
  });

  it("validates nullable learning advice at the database constraint boundaries", () => {
    const parsed = roadmapEditorData.parse(
      data([
        {
          ...node("root", null),
          learningOutcome: "Explain one reviewed system tradeoff.",
          effortHours: 6,
        },
      ]),
    );
    expect(parsed.nodes[0]).toMatchObject({
      learningOutcome: "Explain one reviewed system tradeoff.",
      effortHours: 6,
    });
    expect(
      roadmapEditorData.parse(
        data([
          {
            ...node("root", null),
            learningOutcome: null,
            effortHours: null,
          },
        ]),
      ).nodes[0],
    ).toMatchObject({ learningOutcome: null, effortHours: null });
    for (const invalid of [
      { learningOutcome: "too short", effortHours: 1 },
      { learningOutcome: "A valid learning outcome.", effortHours: 0 },
      { learningOutcome: "A valid learning outcome.", effortHours: 401 },
    ])
      expect(
        roadmapEditorData.safeParse(
          data([{ ...node("root", null), ...invalid }]),
        ).success,
      ).toBe(false);
  });
});
