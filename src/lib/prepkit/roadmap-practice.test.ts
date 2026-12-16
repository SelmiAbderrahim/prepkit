import { describe, expect, it } from "vitest";

import { allRoadmaps } from "@/test/roadmap-integrity";

import {
  PRACTICE_TRACKS,
  parsePracticeQuery,
  roadmapPracticePath,
  roadmapPracticeTarget,
} from "./roadmap-practice";
import { signInIntent } from "./sign-in-intent";

// Prompt 64 P0-5: the interviewer each published roadmap should open.
const EXPECTED: Record<string, { track: string; role: string | null }> = {
  "grind-75-by-topic": { track: "technical", role: "software-engineer" },
  "system-design-fundamentals": {
    track: "system-design",
    role: "backend-engineer",
  },
  "behavioral-star-interviews": {
    track: "behavioral",
    role: "software-engineer",
  },
  "frontend-interview-prep": { track: "technical", role: "frontend-engineer" },
  "backend-interview-prep": { track: "technical", role: "backend-engineer" },
  "ml-engineer-interview-prep": { track: "technical", role: "ml-engineer" },
  "mobile-engineer-interview-prep": {
    track: "technical",
    role: "mobile-engineer",
  },
  "devops-engineer-interview-prep": {
    track: "technical",
    role: "devops-engineer",
  },
  "sre-interview-prep": {
    track: "technical",
    role: "site-reliability-engineer",
  },
  "security-engineer-interview-prep": {
    track: "technical",
    role: "security-engineer",
  },
  "engineering-manager-interview-prep": {
    track: "behavioral",
    role: "engineering-manager",
  },
  "full-stack-interview-prep": {
    track: "technical",
    role: "full-stack-engineer",
  },
  "system-design-deep-dive": {
    track: "system-design",
    role: "software-engineer",
  },
  "sql-interview-prep": { track: "technical", role: "data-engineer" },
  // Prompt 65: the FDE topic's case and design prompts open system design.
  "forward-deployed-engineer-interview-prep": {
    track: "system-design",
    role: "forward-deployed-engineer",
  },
  // Prompt 67 A.2: the AI engineer roadmap's topic is `llm` (genai).
  "ai-engineer-interview-prep": {
    track: "genai-system-design",
    role: "ai-engineer",
  },
  "README.md": { track: "technical", role: "software-engineer" },
  "roadmap.yaml": { track: "technical", role: "data-engineer" },
  "cloud-roadmap.yaml": { track: "technical", role: "data-engineer" },
};

describe("roadmap practice links (prompt 64 P0-5)", () => {
  const roadmaps = allRoadmaps();

  it("maps every published roadmap, and only those, to its interviewer", () => {
    expect(roadmaps.map((roadmap) => roadmap.slug).sort()).toEqual(
      Object.keys(EXPECTED).sort(),
    );
  });

  it.each(roadmaps.map((roadmap) => [roadmap.slug, roadmap] as const))(
    "%s opens the right interviewer with the right role preselected",
    (slug, roadmap) => {
      const target = roadmapPracticeTarget(roadmap);
      expect({ track: target.track, role: target.role }).toEqual(
        EXPECTED[slug],
      );
      const path = roadmapPracticePath(roadmap);
      // Only registry identifiers travel; never the roadmap's title.
      expect(path).not.toContain(encodeURIComponent(roadmap.title));
      const query = Object.fromEntries(
        new URL(path, "http://x.invalid").searchParams,
      );
      expect(parsePracticeQuery(query)).toEqual({
        mode: PRACTICE_TRACKS[target.track],
        role: target.role ?? undefined,
      });
      expect(signInIntent(`/en${path}`)).toEqual({
        kind: "practice",
        mode: PRACTICE_TRACKS[target.track],
        draft: false,
      });
    },
  );

  it("falls back without error for unknown, repeated and old title values", () => {
    expect(
      parsePracticeQuery({
        track: "chess",
        role: "Behavioral interviews with STAR",
      }),
    ).toEqual({ mode: undefined, role: undefined });
    expect(parsePracticeQuery({ mode: "behavioral" })).toEqual({
      mode: "behavioral",
      role: undefined,
    });
    expect(
      parsePracticeQuery({
        track: ["genai-system-design", "technical"],
        role: ["ml-engineer"],
      }),
    ).toEqual({ mode: "genai", role: "ml-engineer" });
    expect(parsePracticeQuery({})).toEqual({
      mode: undefined,
      role: undefined,
    });
    expect(roadmapPracticeTarget({ roleId: null, topicId: "rag" })).toEqual({
      track: "genai-system-design",
      mode: "genai",
      role: null,
    });
    expect(
      roadmapPracticeTarget({ roleId: "not-a-role", topicId: "not-a-topic" }),
    ).toMatchObject({ track: "technical", role: null });
  });
});
