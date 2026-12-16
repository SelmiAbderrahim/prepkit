import "server-only";

/**
 * Redaction helpers for email rendering and log payloads.
 *
 * Email is plaintext in the recipient's inbox AND in any forwarded
 * provider logs. We treat anything that looks like a credential or
 * full-SSN as a bug: callers must not feed sensitive values into a
 * template, and the renderer scrubs anything that slips through.
 *
 * The patterns here are intentionally conservative — false-positives
 * are preferable to leaking a token.
 */

const PATTERNS: { name: string; re: RegExp }[] = [
  // 9-digit SSN with dashes (123-45-6789) or run together (123456789)
  // anchored so it doesn't catch dates like 2026-01-01.
  { name: "ssn", re: /\b\d{3}-\d{2}-\d{4}\b/g },
  { name: "ssn", re: /(?<!\d)\d{9}(?!\d)/g },
  // Common credit-card-ish 13-19 digit runs.
  { name: "card", re: /\b(?:\d[ -]?){13,19}\b/g },
  // Bearer tokens / API keys: very long opaque strings.
  { name: "apiKey", re: /\b(?:re|sk|pk|psk|bearer)_[A-Za-z0-9_-]{16,}\b/gi },
  // Anything looking like an HMAC/JWT — three b64url chunks separated by dots.
  {
    name: "jwt",
    re: /\b[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}\b/g,
  },
];

/**
 * Replace high-entropy / structurally-sensitive substrings with a
 * `[REDACTED:<kind>]` marker. Safe to call on plain text, HTML, or
 * JSON-stringified payloads.
 */
export function redact(value: string): string {
  let out = value;
  for (const { name, re } of PATTERNS) {
    out = out.replace(re, `[REDACTED:${name}]`);
  }
  return out;
}

/**
 * Mask an email address for logs: keep first + last char of the local
 * part and the full domain. `alice@example.com` -> `a***e@example.com`.
 */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf("@");
  if (at < 1) return "***";
  const local = email.slice(0, at);
  const domain = email.slice(at);
  if (local.length === 1) return `${local}***${domain}`;
  if (local.length === 2) return `${local[0]}***${domain}`;
  return `${local[0]}***${local[local.length - 1]}${domain}`;
}

/**
 * Returns the host of a URL, no path/query — used when we want to log
 * that a link was sent without exposing the bearer token in the query.
 */
export function urlOrigin(url: string): string {
  try {
    const u = new URL(url);
    return `${u.protocol}//${u.host}`;
  } catch {
    return "[invalid-url]";
  }
}
