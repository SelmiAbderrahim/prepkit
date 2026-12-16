import { z } from "zod";

import { INTERVIEW_MODES } from "./interview";
import { QUESTION_MODE_BY_TOPIC } from "./question-modes";
import { ROLE_IDS, type RoleId, type TOPIC_IDS } from "./registries";

/**
 * Prompt 64 P0-5: which interviewer a roadmap's "Practice interview" link
 * opens. The mapping is read from what every roadmap definition already
 * stores, its registry `roleId` and `topicId`: a topic with an interviewer
 * mode wins (behavioral → behavioral/STAR, system design → system design,
 * GenAI topics → GenAI system design), otherwise the role's default mode.
 * The URL carries only these non-secret registry identifiers, never the
 * roadmap's title.
 */
export type InterviewMode = (typeof INTERVIEW_MODES)[number];

/** Public URL values for the interviewer modes. */
export const PRACTICE_TRACKS = {
  technical: "technical",
  behavioral: "behavioral",
  "system-design": "system_design",
  "genai-system-design": "genai",
} as const satisfies Record<string, InterviewMode>;
export type PracticeTrack = keyof typeof PRACTICE_TRACKS;

const TRACK_BY_MODE = Object.fromEntries(
  Object.entries(PRACTICE_TRACKS).map(([track, mode]) => [mode, track]),
) as Record<InterviewMode, PracticeTrack>;

/** A role's interviewer when its roadmap has no mode-mapped topic. */
export const ROLE_PRACTICE_MODE = {
  "software-engineer": "technical",
  "frontend-engineer": "technical",
  "backend-engineer": "technical",
  "full-stack-engineer": "technical",
  "data-engineer": "technical",
  "mobile-engineer": "technical",
  "devops-engineer": "technical",
  "site-reliability-engineer": "technical",
  "ml-engineer": "technical",
  // Manager loops are leadership and STAR conversations.
  "engineering-manager": "behavioral",
  "security-engineer": "technical",
  // Prompt 65: FDE loops open with coding; the FDE topic (below in
  // question-modes) routes case and integration-design practice instead.
  "forward-deployed-engineer": "technical",
  // Prompt 67: AI engineer loops centre on building with language models.
  "ai-engineer": "genai",
} as const satisfies Record<RoleId, InterviewMode>;

export type RoadmapPracticeTarget = {
  track: PracticeTrack;
  mode: InterviewMode;
  role: RoleId | null;
};

export function roadmapPracticeTarget(roadmap: {
  roleId: string | null;
  topicId: string | null;
}): RoadmapPracticeTarget {
  const role = ROLE_IDS.find((id) => id === roadmap.roleId) ?? null;
  const topicMode = roadmap.topicId
    ? (
        QUESTION_MODE_BY_TOPIC as Partial<
          Record<(typeof TOPIC_IDS)[number], InterviewMode | null>
        >
      )[roadmap.topicId as (typeof TOPIC_IDS)[number]]
    : null;
  const mode = topicMode ?? (role ? ROLE_PRACTICE_MODE[role] : "technical");
  return { track: TRACK_BY_MODE[mode], mode, role };
}

/** Locale-less `/member/interviews?track=…&role=…` for one roadmap. */
export function roadmapPracticePath(roadmap: {
  roleId: string | null;
  topicId: string | null;
}): string {
  const target = roadmapPracticeTarget(roadmap);
  const query = new URLSearchParams({ track: target.track });
  if (target.role) query.set("role", target.role);
  return `/member/interviews?${query.toString()}`;
}

const trackParam = z
  .enum(Object.keys(PRACTICE_TRACKS) as [PracticeTrack, ...PracticeTrack[]])
  .optional()
  .catch(undefined);
const modeParam = z.enum(INTERVIEW_MODES).optional().catch(undefined);
const roleParam = z.enum(ROLE_IDS).optional().catch(undefined);
const single = (value: unknown) => (Array.isArray(value) ? value[0] : value);

/**
 * Reads the practice page's query. `track` (or the older `mode`) selects
 * the interviewer and `role` a registry role; anything unknown falls back
 * to the default without an error. An older `?role=<roadmap title>` link
 * is not a role id, so it is ignored rather than shown as the target role.
 */
export function parsePracticeQuery(
  query: Record<string, string | string[] | undefined>,
): { mode: InterviewMode | undefined; role: RoleId | undefined } {
  const track = trackParam.parse(single(query.track));
  return {
    mode: track ? PRACTICE_TRACKS[track] : modeParam.parse(single(query.mode)),
    role: roleParam.parse(single(query.role)),
  };
}
