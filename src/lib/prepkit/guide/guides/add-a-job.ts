import type { LiveGuide } from "../types";

/**
 * Targeted job preparation (only while `PREPKIT_FEATURE_TARGETED_PREP` is on): paste a job post, make the brief with
 * your own model (the key area is hands off), read it, then save the job after the consent step (the member's write,
 * proved by its success).
 */
export const addAJob: LiveGuide = {
  id: "add-a-job",
  keywords: ["job", "posting", "brief", "target"],
  preconditions: ["targetedPrep"],
  next: "start-a-practice-session",
  steps: [
    {
      id: "post",
      topicStep: "post",
      target: "job.post",
      route: "/member/jobs/new",
      advanceOn: { type: "value", valid: "filled" },
      keyboard: true,
    },
    {
      id: "brief",
      topicStep: "brief",
      target: "job.brief-action",
      route: "/member/jobs/new",
      advanceOn: { type: "appear", target: "job.brief" },
    },
    {
      id: "review",
      topicStep: "review",
      target: "job.brief",
      route: "/member/jobs/new",
      advanceOn: { type: "appear", target: "job.consent" },
    },
    {
      id: "consent",
      topicStep: "consent",
      target: "job.consent",
      route: "/member/jobs/new",
      commit: true,
      advanceOn: { type: "done", signal: "job-added" },
    },
  ],
};
