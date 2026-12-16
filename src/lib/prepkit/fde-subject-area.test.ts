import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import taxonomyFixture from "./fixtures/taxonomy.json";
import { QUESTION_MODE_BY_TOPIC, topicsForMode } from "./question-modes";
import {
  REGISTRY_SEED_VERSION,
  ROLE_IDS,
  ROLE_REGISTRY,
  TOPIC_IDS,
  TOPIC_REGISTRY,
} from "./registries";
import {
  ROLE_PRACTICE_MODE,
  parsePracticeQuery,
  roadmapPracticeTarget,
} from "./roadmap-practice";
import { SEARCH_SYNONYMS, analyzeSearchQuery } from "./search-synonyms";

/**
 * Prompt 65: Forward Deployed Engineering as a PrepKit subject area. One
 * role and one topic join the taxonomy; every registry keyed by role or topic
 * classifies them, every catalog labels them, and search understands the
 * abbreviation and the variant titles.
 */
const ROLE = "forward-deployed-engineer";
const TOPIC = "forward-deployed-engineering";
const LOCALES = ["en", "es", "fr", "de", "ar", "ru", "zh", "ja"] as const;
const repo = path.resolve(__dirname, "../../..");
const catalog = (locale: string) =>
  JSON.parse(
    readFileSync(path.join(repo, "messages", `${locale}.json`), "utf8"),
  ) as {
    prepkit: {
      registries: {
        roles: Record<string, string>;
        topics: Record<string, string>;
      };
    };
  };

describe("prompt 65 FDE taxonomy", () => {
  it("adds exactly one role and one topic to the fixture and registries", () => {
    // Prompt 67 appended `ai-engineer` after FDE (version 2026-12-13.1);
    // FDE stays the twelfth role and the last topic.
    expect(taxonomyFixture.version >= "2026-12-11.1").toBe(true);
    expect(taxonomyFixture.roles).toHaveLength(13);
    expect(taxonomyFixture.topics).toHaveLength(36);
    expect(taxonomyFixture.roles[11]).toBe(ROLE);
    expect(taxonomyFixture.roles.at(-1)).toBe("ai-engineer");
    expect(taxonomyFixture.topics.at(-1)).toBe(TOPIC);
    expect(ROLE_IDS).toContain(ROLE);
    expect(TOPIC_IDS).toContain(TOPIC);
    expect(ROLE_REGISTRY).toContainEqual({
      id: ROLE,
      slug: ROLE,
      nameKey: `prepkit.registries.roles.${ROLE}`,
    });
    expect(TOPIC_REGISTRY).toContainEqual({
      id: TOPIC,
      slug: TOPIC,
      nameKey: `prepkit.registries.topics.${TOPIC}`,
    });
    expect(
      REGISTRY_SEED_VERSION.startsWith(`${taxonomyFixture.version}+`),
    ).toBe(true);
  });

  it("classifies the role and topic for the practice interviewer", () => {
    // A role without a mode-mapped topic gets the technical interviewer; the
    // FDE topic's case and integration-design questions are design prompts.
    expect(ROLE_PRACTICE_MODE[ROLE]).toBe("technical");
    expect(QUESTION_MODE_BY_TOPIC[TOPIC]).toBe("system_design");
    expect(topicsForMode("system_design")).toContain(TOPIC);
    expect(roadmapPracticeTarget({ roleId: ROLE, topicId: TOPIC })).toEqual({
      track: "system-design",
      mode: "system_design",
      role: ROLE,
    });
    expect(roadmapPracticeTarget({ roleId: ROLE, topicId: null }).mode).toBe(
      "technical",
    );
    // A roadmap step's practice link carries the registry role id, which the
    // practice page accepts and labels from `prepkit.registries.roles`.
    expect(parsePracticeQuery({ track: "system-design", role: ROLE })).toEqual({
      mode: "system_design",
      role: ROLE,
    });
  });

  it("offers Forward Deployed Engineering as a practice role chip in every locale", () => {
    const source = readFileSync(
      path.join(
        process.cwd(),
        "src/components/prepkit/interview/setup-settings-step.tsx",
      ),
      "utf8",
    );
    expect(source).toMatch(/"fde",\s*"ai",\s*\] as const/);
    for (const locale of LOCALES) {
      const catalog = JSON.parse(
        readFileSync(
          path.join(process.cwd(), `messages/${locale}.json`),
          "utf8",
        ),
      );
      const label = catalog.prepkit.practice.wizard.roles.fde as string;
      expect(label.length).toBeGreaterThan(0);
      expect(label).not.toMatch(/[\u2013\u2014]/);
    }
  });

  it.each(LOCALES)(
    "labels the role and topic in %s without dashes",
    (locale) => {
      const { roles, topics } = catalog(locale).prepkit.registries;
      for (const label of [roles[ROLE], topics[TOPIC]]) {
        expect(label?.trim()).toBeTruthy();
        expect(label).not.toMatch(/[–—]/);
      }
    },
  );

  it("keeps the English display and subject names", () => {
    const { roles, topics } = catalog("en").prepkit.registries;
    expect(roles[ROLE]).toBe("Forward Deployed Engineer");
    expect(topics[TOPIC]).toBe("Forward Deployed Engineering");
  });

  it("records the term in the glossary with eight non-empty cells", () => {
    const glossary = readFileSync(
      path.join(repo, "quality/translation-glossary.md"),
      "utf8",
    );
    const row = glossary
      .split("\n")
      .find((line) => line.startsWith("| Forward Deployed Engineer |"));
    expect(row).toBeDefined();
    const cells = (row as string)
      .split("|")
      .slice(2, -1)
      .map((cell) => cell.trim());
    expect(cells).toHaveLength(8);
    expect(cells.every(Boolean)).toBe(true);
    expect(cells.join(" ")).not.toMatch(/[–—]/);
  });
});

describe("prompt 65 FDE search and classification", () => {
  it.each([
    "FDE",
    "fde interview",
    "forward deployed",
    "Forward Deployed Engineer",
    "forward-deployed engineering",
    "FDSE",
    "forward deployed software engineer",
    "deployment strategist",
    "deployed engineer",
    "solutions engineer",
    "customer engineer",
    "フォワードデプロイドエンジニア",
    "前线部署工程师",
  ])("recognizes %j as the FDE subject", (query) => {
    const result = analyzeSearchQuery(query);
    expect(result.synonyms.map((item) => item.id)).toContain(TOPIC);
    expect(result.skillIntent).toBe(true);
  });

  it("points the synonym at the new topic only", () => {
    const synonym = SEARCH_SYNONYMS.find((item) => item.id === TOPIC);
    expect(synonym?.topics).toEqual([TOPIC]);
    expect(SEARCH_SYNONYMS).toHaveLength(12);
  });
});
