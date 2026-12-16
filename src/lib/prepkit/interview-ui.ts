import type { AppRouter } from "@/server/trpc/root";
import type { inferRouterOutputs } from "@trpc/server";
import { interviewText, redactInterviewText } from "./interview";

type Outputs = inferRouterOutputs<AppRouter>;
export type PracticeSession = Outputs["interview"]["read"];
export type PracticeCompany = Pick<
  Outputs["companyQuestions"]["companies"][number],
  | "id"
  | "slug"
  | "name"
  | "allowsAI"
  | "policyStale"
  | "verificationStatus"
  | "policySourceUrl"
  | "sourcePublishedAt"
> & {
  /** P1-9: when PrepKit last checked the policy (ISO), shown separately. */
  verifiedAt?: string | null;
};
export type PracticeWork = {
  sessionId: string | null;
  draft: string;
  attempt: { requestId: string; draft: string; response?: string } | null;
};
export const emptyPracticeWork: PracticeWork = {
  sessionId: null,
  draft: "",
  attempt: null,
};
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function practiceSessionId(value: unknown): string | null {
  return typeof value === "string" && uuid.test(value) ? value : null;
}
export function readPracticeWork(owner: string): PracticeWork {
  try {
    const raw = sessionStorage.getItem(`prepkit.practice.${owner}`);
    if (!raw || raw.length > 50000) return { ...emptyPracticeWork };
    const data = JSON.parse(raw) as PracticeWork;
    if (
      typeof data.draft !== "string" ||
      data.draft.length > 12000 ||
      redactInterviewText(raw) !== raw
    )
      return { ...emptyPracticeWork };
    if (
      data.attempt &&
      (!practiceSessionId(data.attempt.requestId) ||
        !interviewText.safeParse(data.attempt.draft).success ||
        (data.attempt.response !== undefined &&
          !interviewText.safeParse(data.attempt.response).success))
    )
      return { ...emptyPracticeWork };
    return {
      sessionId: practiceSessionId(data.sessionId),
      draft: data.draft,
      attempt: data.attempt ?? null,
    };
  } catch {
    return { ...emptyPracticeWork };
  }
}
export function savePracticeWork(owner: string, work: PracticeWork): boolean {
  try {
    const text = JSON.stringify(work);
    if (text.length > 50000 || redactInterviewText(text) !== text) return false;
    sessionStorage.setItem(`prepkit.practice.${owner}`, text);
    return true;
  } catch {
    return false;
  }
}
export function practiceError(
  error: unknown,
): "rate" | "signIn" | "conflict" | "gone" | "retry" {
  switch ((error as { data?: { code?: string } } | null)?.data?.code) {
    case "UNAUTHORIZED":
      return "signIn";
    case "TOO_MANY_REQUESTS":
      return "rate";
    case "CONFLICT":
      return "conflict";
    case "NOT_FOUND":
      return "gone";
    default:
      return "retry";
  }
}
export function transcriptMarkdown(
  session: PracticeSession,
  labels: { title: string; user: string; assistant: string },
): string {
  return `# ${labels.title}\n\n${session.transcript.map((turn) => `## ${turn.role === "user" ? labels.user : labels.assistant}\n\n${turn.content}`).join("\n\n")}\n`;
}
