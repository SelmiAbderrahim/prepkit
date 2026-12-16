import { describe, expect, it } from "vitest";

import {
  DIRECTORY_KINDS,
  ROADMAP_FILTER_KEYS,
  ROADMAP_SEARCH_MAX_TERMS,
  mentionsRoadmapKind,
  parseDirectoryKind,
  roadmapDirectoryHit,
  roadmapPath,
  roadmapSearchPlan,
  roadmapSearchTerms,
  unsupportedRoadmapFilters,
} from "./directory-search";
import { SEARCH_FILTER_KEYS } from "./navigation";
import { LISTING_TYPE_IDS } from "./registries";

describe("directory entity kinds (prompt 61 P1.6)", () => {
  it("keeps roadmap out of the listing type registry", () => {
    expect(DIRECTORY_KINDS).toEqual(["listing", "roadmap"]);
    expect(LISTING_TYPE_IDS as readonly string[]).not.toContain("roadmap");
  });

  it("parses the kind parameter and falls back to listings", () => {
    expect(parseDirectoryKind("roadmap")).toBe("roadmap");
    expect(parseDirectoryKind(["roadmap", "listing"])).toBe("roadmap");
    for (const value of [undefined, "", "listing", "Roadmap", "question", 1])
      expect(parseDirectoryKind(value)).toBe("listing");
  });

  it("names every listing facet that roadmaps cannot apply", () => {
    expect(ROADMAP_FILTER_KEYS).toEqual(["role", "topic"]);
    expect(unsupportedRoadmapFilters({})).toEqual([]);
    expect(
      unsupportedRoadmapFilters({ role: "ml-engineer", topic: "rag" }),
    ).toEqual([]);
    const all = Object.fromEntries(SEARCH_FILTER_KEYS.map((key) => [key, "x"]));
    expect(unsupportedRoadmapFilters(all)).toEqual(
      SEARCH_FILTER_KEYS.filter((key) => key !== "role" && key !== "topic"),
    );
  });

  it("drops the kind words and bounds the remaining terms", () => {
    expect(roadmapSearchTerms("")).toEqual([]);
    expect(roadmapSearchTerms("Roadmap")).toEqual([]);
    expect(roadmapSearchTerms("ML  roadmaps")).toEqual(["ml"]);
    expect(roadmapSearchTerms("ロードマップ 路线图 kafka Kafka")).toEqual([
      "kafka",
    ]);
    const many = Array.from({ length: 20 }, (_, index) => `t${index}`);
    expect(roadmapSearchTerms(many.join(" "))).toHaveLength(
      ROADMAP_SEARCH_MAX_TERMS,
    );
    expect(roadmapSearchTerms("a".repeat(200))[0]).toHaveLength(80);
    expect(mentionsRoadmapKind("backend Roadmap")).toBe(true);
    expect(mentionsRoadmapKind("backend")).toBe(false);
  });

  it("adds a subject path for a recognized synonym only (prompt 65)", () => {
    expect(roadmapSearchPlan("kafka")).toEqual({
      terms: ["kafka"],
      subjectTopics: [],
      subjectTerms: [],
    });
    expect(roadmapSearchPlan("FDE roadmap")).toEqual({
      terms: ["fde"],
      subjectTopics: ["forward-deployed-engineering"],
      subjectTerms: [],
    });
    expect(roadmapSearchPlan("Forward Deployed Software Engineer sql")).toEqual(
      {
        terms: ["forward", "deployed", "software", "engineer", "sql"],
        subjectTopics: ["forward-deployed-engineering"],
        subjectTerms: ["sql"],
      },
    );
    expect(roadmapSearchPlan("")).toEqual({
      terms: [],
      subjectTopics: [],
      subjectTerms: [],
    });
  });

  it("adapts a roadmap row to a typed directory hit with a locale-less path", () => {
    const roadmap = {
      id: "11111111-1111-4111-8111-111111111111",
      slug: "grind-75-by-topic",
      title: "Grind 75 by topic",
      description: "Regrouped by topic.",
      roleId: "software-engineer",
      topicId: null,
      origin: "derived" as const,
      license: "mit",
      sourceRepo: "tech-interview-handbook",
      sourceCommit: "e1d28e8886c0b6ff3e50da991ce0e895134ddc59",
      lastSynced: "2026-10-02T00:00:00.000Z",
      attribution: { party: "Yangshun Tay" },
      nodeCount: 16,
      stepCount: 15,
    };
    expect(roadmapDirectoryHit(roadmap)).toEqual({
      kind: "roadmap",
      roadmap,
      href: "/roadmaps/grind-75-by-topic",
    });
    expect(roadmapPath("a b")).toBe("/roadmaps/a%20b");
  });
});
