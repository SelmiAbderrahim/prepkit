import "server-only";

/**
 * Audit log lines for sign-in and rate-limit events.
 *
 * **Hard rules** (enforced by the redaction pass below):
 *   - No secrets (BETTER_AUTH_SECRET, etc.).
 *   - No card data.
 *   - No full SSN (only last 4 is allowed elsewhere; this logger refuses
 *     any 9-digit run formatted as an SSN).
 *   - No personal data (PK55-006): `email` and `ip` are accepted for
 *     backwards compatibility but never emitted. The sink receives `null`
 *     for both, so container stdout and SIEM exports stay free of them.
 *
 * The default sink is a `console.log` JSON line so it lands in the
 * container log driver. Production swaps `setAuditSink` for a hook
 * that ships to the SIEM.
 */

export type AuditEventKind =
  | "auth.magiclink.requested"
  | "ratelimit.hit"
  | "ratelimit.blocked";

export type AuditEvent = {
  kind: AuditEventKind;
  /** ISO timestamp; defaulted to now if omitted. */
  at?: string;
  /** Authenticated user id, if any. */
  userId?: string | null;
  /** Accepted but never emitted: personal data stays out of audit logs. */
  email?: string | null;
  /** Accepted but never emitted: personal data stays out of audit logs. */
  ip?: string | null;
  /**
   * Free-form metadata. Redacted before emission — never put a secret
   * here trusting the redactor; the redactor is the last line of defense,
   * not the first.
   */
  meta?: Record<string, unknown>;
};

export type AuditSink = (event: AuditEvent) => void | Promise<void>;

const SECRET_HINT_KEYS = new Set([
  "password",
  "secret",
  "token",
  "apikey",
  "api_key",
  "authorization",
  "auth",
  "cookie",
  "session",
  "ssn",
  "social_security_number",
  "card",
  "card_number",
  "cardnumber",
  "cvv",
  "cvc",
  "pan",
]);

const SSN_PATTERN = /\b\d{3}-?\d{2}-?\d{4}\b/g;
const CARD_PATTERN = /\b(?:\d[ -]?){13,19}\b/g;
const BEARER_PATTERN = /Bearer\s+[A-Za-z0-9._\-=]+/g;

/**
 * Recursively scrub sensitive fields out of a plain object. Strings
 * matching SSN / card / bearer-token patterns are replaced with
 * `[redacted]` no matter where they appear. Keys whose names hint at
 * secrets are dropped entirely.
 */
export function redactMeta(
  meta: Record<string, unknown> | undefined,
): Record<string, unknown> {
  if (!meta) return {};
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(meta)) {
    const keyLower = k.toLowerCase();
    if (SECRET_HINT_KEYS.has(keyLower)) {
      out[k] = "[redacted]";
      continue;
    }
    out[k] = scrub(v);
  }
  return out;
}

function scrub(v: unknown): unknown {
  if (typeof v === "string") {
    return v
      .replace(SSN_PATTERN, "[redacted-ssn]")
      .replace(CARD_PATTERN, "[redacted-card]")
      .replace(BEARER_PATTERN, "[redacted-token]");
  }
  if (Array.isArray(v)) return v.map(scrub);
  if (v && typeof v === "object") {
    return redactMeta(v as Record<string, unknown>);
  }
  return v;
}

const defaultAuditSink: AuditSink = (event) => {
  // Single JSON line per event so container log drivers can ingest.
  // eslint-disable-next-line no-console
  console.log(JSON.stringify({ audit: event }));
};

let _sink: AuditSink = defaultAuditSink;

export function setAuditSink(sink: AuditSink): void {
  _sink = sink;
}

/** Reset the sink to the default console writer. Used by tests. */
export function resetAuditSink(): void {
  _sink = defaultAuditSink;
}

/**
 * Emit one audit event. Never throws — a logger that crashes the
 * request path is worse than a missed log line.
 */
export async function audit(event: AuditEvent): Promise<void> {
  try {
    const safe: AuditEvent = {
      kind: event.kind,
      at: event.at ?? new Date().toISOString(),
      userId: event.userId ?? null,
      email: null,
      ip: null,
      meta: redactMeta(event.meta),
    };
    await _sink(safe);
  } catch {
    // swallow — never fail the request because of logging
  }
}
