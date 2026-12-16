import { stripLocale } from "@/lib/i18n/config";

import type { INTERVIEW_MODES } from "./interview";
import { parsePracticeQuery } from "./roadmap-practice";

export type InterviewMode = (typeof INTERVIEW_MODES)[number];

/**
 * What a visitor was about to do when sign-in interrupted them, read only
 * from the already-validated `next` return path. The sign-in page names
 * that action so the gate keeps
 * its context; an unknown path has no intent and shows the generic page.
 */
export type SignInIntent =
  | { kind: "practice"; mode: InterviewMode | null; draft: boolean }
  | { kind: "save" }
  | { kind: "track" };

const PLACEHOLDER_ORIGIN = "http://prepkit.invalid";

export function signInIntent(next: string | null): SignInIntent | null {
  if (!next) return null;
  const url = new URL(next, PLACEHOLDER_ORIGIN);
  const path = stripLocale(url.pathname).replace(/\/+$/, "");
  const param = (name: string) => url.searchParams.get(name);
  if (path === "/member/interviews") {
    // Prompt 64 P0-5: roadmap links carry `track`; older links `mode`.
    const mode =
      parsePracticeQuery({
        track: param("track") ?? undefined,
        mode: param("mode") ?? undefined,
      }).mode ?? null;
    return { kind: "practice", mode, draft: param("draft") === "1" };
  }
  if (path === "/member/saved") return { kind: "save" };
  // A landing "Save" returns to the listing, where the device copy is
  // offered for sync into the new account.
  if (path.startsWith("/listings/") && param("save") === "1")
    return { kind: "save" };
  if (path === "/member/progress" || path.startsWith("/roadmaps/"))
    return { kind: "track" };
  return null;
}

/** `/member/interviews?mode=…`: the practice return path with its mode. */
export function practiceIntentPath(
  mode: InterviewMode,
  options: { draft?: boolean } = {},
): string {
  const query = new URLSearchParams({ mode });
  if (options.draft) query.set("draft", "1");
  return `/member/interviews?${query.toString()}`;
}

/** `/listings/<slug>?save=1`: where a guest "Save" resumes after sign-in. */
export function saveIntentPath(slug: string): string {
  return `/listings/${encodeURIComponent(slug)}?save=1`;
}
