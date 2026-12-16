/**
 * Browser-safe mapping from a tRPC failure to the member-facing state of a
 * detail-page action (prompt 33). Every kind has one safe next step in the
 * UI: `offline` waits for the connection, `signIn` keeps the draft and asks
 * for sign-in, `rateLimit` asks the
 * member to wait, `conflict` reloads the latest state, `gone` explains the
 * item is unpublished, and `retry` offers another attempt.
 */
export type ActionErrorKind =
  | "offline"
  | "signIn"
  | "rateLimit"
  | "conflict"
  | "gone"
  | "retry";

type ErrorLike = { data?: { code?: unknown } | null };

export function isOffline(): boolean {
  return typeof navigator !== "undefined" && navigator.onLine === false;
}

export function classifyActionError(error: unknown): ActionErrorKind {
  if (isOffline()) return "offline";
  const data = (error as ErrorLike | null)?.data;
  if (!data) return "retry";
  switch (data.code) {
    case "UNAUTHORIZED":
      return "signIn";
    case "TOO_MANY_REQUESTS":
      return "rateLimit";
    case "CONFLICT":
      return "conflict";
    case "NOT_FOUND":
      return "gone";
    default:
      return "retry";
  }
}

/** Random request ID for a single member action (idempotent retries). */
export function newRequestId(prefix: string): string {
  const random =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  return `${prefix}-${random}`.slice(0, 120);
}
