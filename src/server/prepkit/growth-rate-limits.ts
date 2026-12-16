import "server-only";

import { type LimitConfig, type LimitResult, check } from "@/lib/rate-limit";
import type { RedisLike } from "@/lib/redis";

/**
 * Prompt 41 budgets for the newsletter, submission-helper and badge
 * surfaces. Same sliding-window helper and independent
 * IP/subject budgets as `rate-limits.ts`. Subjects are an email hash, a
 * status-token hash, or a member id; never a raw address or token.
 */
export const GROWTH_RATE_LIMITS = {
  "prepkit.newsletter.subscribe": {
    ip: { limit: 10, windowMs: 60 * 60_000 },
    subject: { limit: 3, windowMs: 24 * 60 * 60_000 },
  },
  "prepkit.newsletter.manage": {
    ip: { limit: 30, windowMs: 10 * 60_000 },
    subject: { limit: 20, windowMs: 10 * 60_000 },
  },
  "prepkit.submissions.duplicate": {
    ip: { limit: 60, windowMs: 60_000 },
    subject: { limit: 60, windowMs: 60_000 },
  },
  "prepkit.submissions.badge": {
    ip: { limit: 20, windowMs: 60 * 60_000 },
    subject: { limit: 6, windowMs: 60 * 60_000 },
  },
} as const satisfies Record<string, { ip: LimitConfig; subject: LimitConfig }>;

export type GrowthRateLimitScope = keyof typeof GROWTH_RATE_LIMITS;

export async function checkGrowthRateLimit(
  scope: GrowthRateLimitScope,
  ids: { ip: string | null; subject: string | null },
  opts?: { redis?: RedisLike; now?: () => number },
): Promise<LimitResult> {
  const cfg = GROWTH_RATE_LIMITS[scope];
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
