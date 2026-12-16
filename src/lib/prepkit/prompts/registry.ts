import type { z } from "zod";

import {
  type InterviewReport,
  type InterviewTranscriptTurn,
  RUBRIC_CRITERIA,
  type RubricCriterionResult,
  interviewReport,
} from "../interview";
import type { UntrustedPayload } from "../interview-browser";
import { CORE_RUBRIC, type RubricRef, extraDimensionKeys } from "../rubric";
import {
  type GapPlan,
  type JobQuestionSet,
  type RoleBrief,
  briefProblem,
  gapPlan,
  jobQuestionSet,
  normalizeGapPlan,
  questionSetProblem,
  roleBrief,
  verifyBrief,
} from "../jobs";
import { type DrillGrade, drillGrade, unfoundDrillQuotes } from "../drills";
import {
  type DirectGrade,
  type ReviewGrade,
  directGrade,
  findingsText,
  reviewGrade,
} from "../scenarios";
import {
  type DirectReportInput,
  ROUND_DIRECT_PROMPT_VERSION,
  ROUND_REVIEW_PROMPT_VERSION,
  type ReviewJudgeInput,
  directReportPrompt,
  reviewJudgePrompt,
} from "./ai-round";
import {
  DRILL_GRADE_PROMPT_VERSION,
  type DrillGradeInput,
  drillGradePrompt,
} from "./drill-grade";
import {
  GAP_PLAN_PROMPT_VERSION,
  type GapPlanInput,
  gapPlanPrompt,
} from "./gap-plan";
import {
  JOB_QUESTIONS_PROMPT_VERSION,
  type JobQuestionsInput,
  jobQuestionsPrompt,
} from "./job-questions";
import {
  ROLE_BRIEF_PROMPT_VERSION,
  type RoleBriefInput,
  roleBriefPrompt,
} from "./role-brief";
import {
  INTERVIEW_REPORT_PROMPT_VERSION,
  reportInstructions,
} from "./interview-report";

/**
 * Every structured prompt with its version, its output schema and the checks
 * its fixtures assert (prompt 67, F0.6). The fixture test and the
 * operator-run replay (`scripts/replay-prepkit-prompts.ts`) share this list,
 * so a prompt cannot be added without both.
 */
export type PromptEntry<Input = never, Schema extends z.ZodTypeAny = never> = {
  id: string;
  version: string;
  build: (input: Input) => { system: string; payload: UntrustedPayload };
  schema: Schema;
  /** Problems with a schema-valid output; an empty list passes. */
  problems: (input: Input, output: z.output<Schema>) => string[];
};

/** Quotes that are not an exact substring of the member turn they name. */
export function unfoundQuotes(
  dimensions: Record<string, RubricCriterionResult>,
  turns: readonly InterviewTranscriptTurn[],
): string[] {
  return Object.entries(dimensions).flatMap(([key, item]) =>
    item.evidence.flatMap((entry) =>
      turns.some(
        (turn) =>
          turn.role === "user" &&
          turn.id === entry.turnId &&
          turn.content.includes(entry.excerpt),
      )
        ? []
        : [`${key}: quote not found in the member's text`],
    ),
  );
}

export type ReportPromptInput = {
  transcript: InterviewTranscriptTurn[];
  rubric?: RubricRef;
};
const interviewReportPrompt: PromptEntry<
  ReportPromptInput,
  typeof interviewReport
> = {
  id: "interview-report",
  version: INTERVIEW_REPORT_PROMPT_VERSION,
  build: ({ transcript, rubric }) => ({
    system: reportInstructions(rubric),
    payload: { untrustedTranscript: transcript },
  }),
  schema: interviewReport,
  problems: ({ transcript, rubric }, output: InterviewReport) => {
    const extra = extraDimensionKeys(rubric ?? CORE_RUBRIC);
    const got = Object.keys(output.extensions ?? {});
    return [
      ...unfoundQuotes(
        {
          ...Object.fromEntries(
            RUBRIC_CRITERIA.map((key) => [key, output[key]]),
          ),
          ...(output.extensions ?? {}),
        },
        transcript,
      ),
      ...got.filter((key) => !extra.includes(key)).map((key) => `extra ${key}`),
      ...extra.filter((key) => !got.includes(key)).map((key) => `no ${key}`),
    ];
  },
};

const roleBriefEntry: PromptEntry<RoleBriefInput, typeof roleBrief> = {
  id: "role-brief",
  version: ROLE_BRIEF_PROMPT_VERSION,
  build: roleBriefPrompt,
  schema: roleBrief,
  problems: (input, output: RoleBrief) => {
    const problem = briefProblem(output, input.jobPost);
    const verified = verifyBrief(output, input.jobPost, input.resume);
    return [
      ...(problem ? [problem] : []),
      ...(verified.requirements.length !== output.requirements.length
        ? ["a requirement quote is not in the job post"]
        : []),
      ...output.requirements
        .filter(
          (item) =>
            item.resumeQuote !== null &&
            !(input.resume ?? "").includes(item.resumeQuote),
        )
        .map((item) => `${item.id}: resume quote not in the resume`),
    ];
  },
};

const jobQuestionsEntry: PromptEntry<JobQuestionsInput, typeof jobQuestionSet> =
  {
    id: "job-questions",
    version: JOB_QUESTIONS_PROMPT_VERSION,
    build: jobQuestionsPrompt,
    schema: jobQuestionSet,
    problems: (input, output: JobQuestionSet) => {
      const problem = questionSetProblem(
        output,
        input.brief,
        new Set(input.bank.map((item) => item.id)),
      );
      return problem ? [problem] : [];
    },
  };

const gapPlanEntry: PromptEntry<GapPlanInput, typeof gapPlan> = {
  id: "gap-plan",
  version: GAP_PLAN_PROMPT_VERSION,
  build: gapPlanPrompt,
  schema: gapPlan,
  problems: (input, output: GapPlan) => {
    const normalized = normalizeGapPlan(output, {
      brief: input.brief,
      hasResume: input.hasResume,
      turns: input.turns,
      candidates: new Set(input.candidates.map((item) => item.id)),
    });
    return [
      ...(normalized.gaps.length !== output.gaps.length
        ? ["a gap names an unknown requirement or candidate"]
        : []),
      ...normalized.gaps
        .filter(
          (gap, index) =>
            JSON.stringify(gap.evidence) !==
            JSON.stringify(output.gaps[index]?.evidence),
        )
        .map((gap) => `${gap.id}: answer quote not found`),
    ];
  },
};

const drillGradeEntry: PromptEntry<DrillGradeInput, typeof drillGrade> = {
  id: "drill-grade",
  version: DRILL_GRADE_PROMPT_VERSION,
  build: drillGradePrompt,
  schema: drillGrade,
  problems: (input, output: DrillGrade) =>
    unfoundDrillQuotes(output, input.answer).map(
      () => "a quote is not in the answer",
    ),
};

const unquoted = (
  dimensions: Record<string, { status: string; evidence: string[] }>,
  text: string,
) =>
  Object.entries(dimensions).flatMap(([key, item]) =>
    item.evidence.some((quote) => !text.includes(quote))
      ? [`${key}: quote not in the candidate's text`]
      : [],
  );

const roundReviewEntry: PromptEntry<ReviewJudgeInput, typeof reviewGrade> = {
  id: "round-review",
  version: ROUND_REVIEW_PROMPT_VERSION,
  build: reviewJudgePrompt,
  schema: reviewGrade,
  problems: (input, output: ReviewGrade) => {
    const want = input.pairs.map((p) => `${p.defectId}:${p.findingId}`).sort();
    const got = output.pairs.map((p) => `${p.defectId}:${p.findingId}`).sort();
    return [
      ...(JSON.stringify(want) === JSON.stringify(got)
        ? []
        : ["pairs differ from the line-range pairing"]),
      ...unquoted(
        output.dimensions,
        findingsText({ findings: input.findings, plan: input.plan }),
      ),
    ];
  },
};

const roundDirectEntry: PromptEntry<DirectReportInput, typeof directGrade> = {
  id: "round-direct",
  version: ROUND_DIRECT_PROMPT_VERSION,
  build: directReportPrompt,
  schema: directGrade,
  problems: (input, output: DirectGrade) =>
    unquoted(
      output.dimensions,
      input.transcript
        .filter((turn) => turn.role === "user")
        .map((turn) => turn.content)
        .join("\n"),
    ),
};

// biome-ignore lint/suspicious/noExplicitAny: each entry pairs its own input and schema.
export const PROMPT_REGISTRY: PromptEntry<any, any>[] = [
  interviewReportPrompt,
  roleBriefEntry,
  jobQuestionsEntry,
  gapPlanEntry,
  drillGradeEntry,
  roundReviewEntry,
  roundDirectEntry,
];
