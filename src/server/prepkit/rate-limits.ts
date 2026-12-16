import "server-only";

import { type LimitConfig, type LimitResult, check } from "@/lib/rate-limit";
import type { RedisLike } from "@/lib/redis";

/**
 * PrepKit rate-limit budgets, applied with the shared sliding-window helper
 * in `src/lib/rate-limit.ts`. The IP and subject budgets are independent.
 * `subject` is the session user id, or a SHA-256 hash of the normalized
 * email for sign-in, so no raw address becomes part of a Redis key.
 */
export const PREPKIT_RATE_LIMITS = {
  "prepkit.support.write": {
    ip: { limit: 120, windowMs: 60_000 },
    subject: { limit: 120, windowMs: 60 * 60_000 },
  },
  "prepkit.support.webhook": {
    ip: { limit: 300, windowMs: 60_000 },
    subject: { limit: 60, windowMs: 60 * 60_000 },
  },
  "prepkit.auth.signIn": {
    ip: { limit: 5, windowMs: 5 * 60_000 },
    subject: { limit: 3, windowMs: 15 * 60_000 },
  },
  "prepkit.submissions.create": {
    ip: { limit: 10, windowMs: 60 * 60_000 },
    subject: { limit: 5, windowMs: 24 * 60 * 60_000 },
  },
  "prepkit.members.upvote": {
    ip: { limit: 120, windowMs: 60_000 },
    subject: { limit: 60, windowMs: 60_000 },
  },
  "prepkit.members.report": {
    ip: { limit: 20, windowMs: 60 * 60_000 },
    subject: { limit: 10, windowMs: 60 * 60_000 },
  },
  "prepkit.account.read": {
    ip: { limit: 120, windowMs: 60_000 },
    subject: { limit: 60, windowMs: 60_000 },
  },
  "prepkit.account.write": {
    ip: { limit: 60, windowMs: 10 * 60_000 },
    subject: { limit: 30, windowMs: 10 * 60_000 },
  },
  "prepkit.account.export": {
    ip: { limit: 10, windowMs: 60 * 60_000 },
    subject: { limit: 5, windowMs: 60 * 60_000 },
  },
  "prepkit.account.delete": {
    ip: { limit: 10, windowMs: 60 * 60_000 },
    subject: { limit: 5, windowMs: 60 * 60_000 },
  },
  // Prompt 67: reads and writes of saved jobs.
  "prepkit.jobs.read": {
    ip: { limit: 120, windowMs: 60_000 },
    subject: { limit: 60, windowMs: 60_000 },
  },
  "prepkit.jobs.write": {
    ip: { limit: 60, windowMs: 10 * 60_000 },
    subject: { limit: 30, windowMs: 10 * 60_000 },
  },
  "prepkit.drills.read": {
    ip: { limit: 120, windowMs: 60_000 },
    subject: { limit: 60, windowMs: 60_000 },
  },
  "prepkit.drills.write": {
    ip: { limit: 60, windowMs: 10 * 60_000 },
    subject: { limit: 30, windowMs: 10 * 60_000 },
  },
  "prepkit.rounds.read": {
    ip: { limit: 120, windowMs: 60_000 },
    subject: { limit: 60, windowMs: 60_000 },
  },
  "prepkit.rounds.write": {
    ip: { limit: 60, windowMs: 10 * 60_000 },
    subject: { limit: 30, windowMs: 10 * 60_000 },
  },
  // Prompt 68: flashcard marks (one per card flip) and the guest merge.
  "prepkit.flashcards.read": {
    ip: { limit: 120, windowMs: 60_000 },
    subject: { limit: 60, windowMs: 60_000 },
  },
  "prepkit.flashcards.write": {
    ip: { limit: 240, windowMs: 60_000 },
    subject: { limit: 120, windowMs: 60_000 },
  },
} as const satisfies Record<string, { ip: LimitConfig; subject: LimitConfig }>;

export type PrepkitRateLimitScope = keyof typeof PREPKIT_RATE_LIMITS;

export async function checkPrepkitRateLimit(
  scope: PrepkitRateLimitScope,
  ids: { ip: string | null; subject: string | null },
  opts?: { redis?: RedisLike; now?: () => number },
): Promise<LimitResult> {
  const cfg = PREPKIT_RATE_LIMITS[scope];
  if (ids.ip) {
    const res = await check(`${scope}:ip`, ids.ip, cfg.ip, opts);
    if (!res.ok) return res;
  }
  if (ids.subject) {
    const res = await check(`${scope}:subject`, ids.subject, cfg.subject, opts);
    if (!res.ok) return res;
  }
  return { ok: true, remaining: Number.POSITIVE_INFINITY, retryAfterMs: 0 };
}
