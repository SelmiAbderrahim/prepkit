import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import {
  roadmapPracticeFile,
  roadmapPracticeIssues,
} from "./roadmap-practice-seed";
import { type RoadmapSeedFile, validateRoadmapSeed } from "./roadmap-seed";

// Prompt 64 P1-2 / P2-1: the reviewed step → practice question map.
const QUESTIONS = "data/prepkit-seed/original-questions";
const definitions = validateRoadmapSeed(
  JSON.parse(
    readFileSync("data/prepkit-seed/roadmap-definitions.json", "utf8"),
  ),
) as RoadmapSeedFile;
const file = roadmapPracticeFile.parse(
  JSON.parse(readFileSync("data/prepkit-seed/roadmap-practice.json", "utf8")),
);
// Every reviewed original question file publishes its questions as
// approved through `original-questions-import`.
const reviewed = new Set(
  readdirSync(QUESTIONS)
    .filter((name) => name.endsWith(".json"))
    .flatMap(
      (name) =>
        (
          JSON.parse(readFileSync(join(QUESTIONS, name), "utf8")) as {
            questions: { slug: string }[];
          }
        ).questions,
    )
    .map((question) => question.slug),
);

describe("roadmap practice questions (prompt 64 P1-2, P2-1)", () => {
  it("maps only existing, reviewed questions to real steps", () => {
    expect(
      roadmapPracticeIssues(file, definitions, (slug) => reviewed.has(slug)),
    ).toEqual([]);
  });

  it("gives every PrepKit-written roadmap at least one mapped step", () => {
    const mapped = new Set(file.roadmaps.map((roadmap) => roadmap.slug));
    const original = definitions.roadmaps
      .filter((roadmap) => roadmap.origin === "original")
      .map((roadmap) => roadmap.slug);
    expect(original.filter((slug) => !mapped.has(slug))).toEqual([]);
    for (const roadmap of file.roadmaps)
      expect(roadmap.steps.length, roadmap.slug).toBeGreaterThan(0);
  });

  it("covers the requested mappings", () => {
    const step = (slug: string, key: string) =>
      file.roadmaps
        .find((roadmap) => roadmap.slug === slug)
        ?.steps.find((item) => item.key === key)?.practice ?? [];
    expect(step("system-design-fundamentals", "scaling")).toContain(
      "public-api-rate-limiter-design",
    );
    expect(step("system-design-fundamentals", "caching")).toContain(
      "news-site-cdn-cache-invalidation-design",
    );
    expect(step("system-design-fundamentals", "apis")).toEqual([
      "notification-fanout-service-design",
      "delayed-and-recurring-job-scheduler-design",
    ]);
    expect(step("system-design-fundamentals", "storage")).toContain(
      "payments-double-entry-ledger-design",
    );
    const behavioral = [...reviewed].filter((slug) =>
      slug.startsWith("behavioral-"),
    );
    const star = file.roadmaps
      .find((roadmap) => roadmap.slug === "behavioral-star-interviews")
      ?.steps.flatMap((item) => item.practice);
    expect(new Set(star)).toEqual(new Set(behavioral));
  });

  it("refuses unknown or unapproved questions, non-steps and other roadmaps", () => {
    const bad = roadmapPracticeFile.parse({
      version: 1,
      reviewedAt: "2026-12-10T00:00:00.000Z",
      roadmaps: [
        {
          slug: "system-design-fundamentals",
          steps: [
            { key: "scaling", practice: ["not-a-question"] },
            { key: "root", practice: ["public-api-rate-limiter-design"] },
          ],
        },
        {
          slug: "grind-75-by-topic",
          steps: [{ key: "x", practice: ["public-api-rate-limiter-design"] }],
        },
      ],
    });
    expect(
      roadmapPracticeIssues(bad, definitions, (slug) => reviewed.has(slug)),
    ).toEqual([
      "unapproved-question:system-design-fundamentals:scaling:not-a-question",
      "not-a-step:system-design-fundamentals:root",
      "not-prepkit-roadmap:grind-75-by-topic",
    ]);
    expect(() =>
      roadmapPracticeFile.parse({
        version: 1,
        reviewedAt: "2026-12-10T00:00:00.000Z",
        roadmaps: [
          {
            slug: "sql-interview-prep",
            steps: [{ key: "joins", practice: ["a", "b", "c", "d"] }],
          },
        ],
      }),
    ).toThrow();
  });
});
