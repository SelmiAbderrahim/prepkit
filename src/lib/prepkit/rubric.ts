import { z } from "zod";

/**
 * Rubric registry (prompt 67). Browser-safe and shared with the server.
 *
 * Version 1 is the original four-criterion report, which carries no version
 * field. Version 2 keeps those four criteria and their 1-4 scale unchanged
 * and adds optional dimension sets, so core trends may compare the two.
 * Changing the meaning of a score or of a listed dimension needs version 3.
 */
export const RUBRIC_VERSION = 2;
/** Reports written before the registry existed. */
export const LEGACY_RUBRIC_VERSION = 1;

export const CORE_DIMENSIONS = [
  "correctness",
  "communication",
  "tradeoffs",
  "ai_fluency",
] as const;
export type CoreDimension = (typeof CORE_DIMENSIONS)[number];

/** Added to a session that practises AI-engineering questions. */
export const AI_ENGINEERING_DIMENSIONS = [
  "evaluation_thinking",
  "cost_latency",
] as const;

/**
 * The AI-allowed-round set. `round_communication` is its own dimension: it
 * scores explaining findings about someone else's code, which is a different
 * skill from the core `communication` of a spoken answer. None of these rolls
 * up into `ai_fluency`.
 */
export const AI_ROUND_DIMENSIONS = [
  "problem_framing",
  "direction_quality",
  "verification",
  "code_judgment",
  "round_communication",
] as const;

export const RUBRIC_EXTENSIONS = {
  ai_engineering: AI_ENGINEERING_DIMENSIONS,
} as const;
export type RubricExtension = keyof typeof RUBRIC_EXTENSIONS;
export const RUBRIC_EXTENSION_IDS = Object.keys(RUBRIC_EXTENSIONS) as [
  RubricExtension,
  ...RubricExtension[],
];

export const RUBRIC_SCOPES = ["core", "extension", "round", "job"] as const;
export type RubricScope = (typeof RUBRIC_SCOPES)[number];

type Levels = readonly [string, string, string, string];
/** Grader-facing definitions. UI labels live in the message catalogs. */
export const DIMENSION_DEFINITIONS: Record<
  string,
  { description: string; levels: Levels }
> = {
  evaluation_thinking: {
    description:
      "How the member would measure whether an AI system works: offline sets, judges, regressions, online signals.",
    levels: [
      "No way to tell good output from bad, or only trying it by hand.",
      "Names a metric or a test set without linking it to the failure that matters.",
      "Builds an evaluation around the task's real failures, with small gaps.",
      "Covers offline and online checks, their blind spots, and what result would change the decision.",
    ],
  },
  cost_latency: {
    description:
      "Reasoning about tokens, model choice, caching, batching and response time as design constraints.",
    levels: [
      "Ignores cost and latency.",
      "Mentions them without numbers or a lever.",
      "Names the main driver and a workable lever, with small gaps.",
      "Estimates the driver, compares levers, and states what quality they give up.",
    ],
  },
  problem_framing: {
    description:
      "States the goal, constraints and edge cases before judging or requesting code.",
    levels: [
      "Starts without stating what correct means.",
      "Restates the task but misses a key constraint.",
      "States goal and constraints, with small gaps.",
      "States goal, constraints, edge cases and how they will be checked.",
    ],
  },
  direction_quality: {
    description:
      "How precise and checkable the instructions to the assistant are.",
    levels: [
      "Vague requests that leave the assistant to guess.",
      "Clear request without constraints or acceptance checks.",
      "Specific request with constraints, with small gaps.",
      "Specific, bounded requests with acceptance checks and useful corrections.",
    ],
  },
  verification: {
    description:
      "Whether the member checks the output: tests that can fail, inputs, reasoning about behaviour.",
    levels: [
      "Accepts output without a check.",
      "Proposes a check that would not catch the defect.",
      "Proposes a check that catches the main defect.",
      "Proposes focused checks that would catch each defect and its regressions.",
    ],
  },
  code_judgment: {
    description:
      "Finding real defects, ranking them by impact, and avoiding false alarms.",
    levels: [
      "Misses the main defects or reports mostly false alarms.",
      "Finds a defect without explaining why it matters.",
      "Finds the main defects and explains them, with small gaps.",
      "Finds the defects, ranks them by impact and proposes sound fixes.",
    ],
  },
  round_communication: {
    description:
      "Explains findings and decisions so a reviewer can act on them.",
    levels: [
      "Hard to follow or only a verdict.",
      "States what is wrong without why or where.",
      "States what, where and why, with small gaps.",
      "Concise, ordered by importance, and clear about what is unsure.",
    ],
  },
};

const line = (max: number) => z.string().trim().min(1).max(max);

/** At most three dimensions written for one job, each with its own scale. */
export const jobDimension = z
  .object({
    key: z.enum(["job_1", "job_2", "job_3"]),
    name: line(80),
    description: line(300),
    levels: z.tuple([line(240), line(240), line(240), line(240)]),
  })
  .strict();
export type JobDimension = z.infer<typeof jobDimension>;
export const jobDimensions = z
  .array(jobDimension)
  .max(3)
  .refine((list) => new Set(list.map((item) => item.key)).size === list.length);

/** The rubric a session is graded with, stored with the session. */
export const rubricRef = z
  .object({
    version: z.literal(RUBRIC_VERSION),
    extensions: z
      .array(z.enum(RUBRIC_EXTENSION_IDS))
      .max(RUBRIC_EXTENSION_IDS.length)
      .refine((list) => new Set(list).size === list.length),
    job: jobDimensions,
  })
  .strict();
export type RubricRef = z.infer<typeof rubricRef>;
export const CORE_RUBRIC: RubricRef = {
  version: RUBRIC_VERSION,
  extensions: [],
  job: [],
};

/** Dimension keys beyond the core four, in report order. */
export function extraDimensionKeys(rubric: RubricRef): string[] {
  return [
    ...rubric.extensions.flatMap((id) => [...RUBRIC_EXTENSIONS[id]]),
    ...rubric.job.map((item) => item.key),
  ];
}

/** Description and levels for one dimension, for a grader prompt. */
export function dimensionDefinition(
  key: string,
  job: readonly JobDimension[] = [],
): { description: string; levels: readonly string[] } | null {
  return (
    job.find((item) => item.key === key) ?? DIMENSION_DEFINITIONS[key] ?? null
  );
}

export function dimensionScope(key: string): RubricScope {
  if ((CORE_DIMENSIONS as readonly string[]).includes(key)) return "core";
  if ((AI_ROUND_DIMENSIONS as readonly string[]).includes(key)) return "round";
  return key.startsWith("job_") ? "job" : "extension";
}
