import { DetailActions, KeyFacts } from "./detail-parts";
import { MemberActionsBoundary } from "./member-boundary";
import { RoadmapChecklist } from "./roadmap-checklist";

/**
 * Member-facing pieces for the company and role programmatic pages (prompt
 * 33). Only those route wrappers import this module, so the other families
 * do not ship the member client leaves.
 */
export const directoryMemberSlots = {
  Boundary: MemberActionsBoundary,
  Actions: DetailActions,
  Facts: KeyFacts,
  Checklist: RoadmapChecklist,
};

export type DirectoryMemberSlots = typeof directoryMemberSlots;
