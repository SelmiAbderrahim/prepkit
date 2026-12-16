import "server-only";

import { env } from "./env";
import type { RedisLike } from "./redis";
import { getRedis } from "./redis";

/**
 * Sliding-window rate limiter backed by Redis sorted sets.
 *
 * Algorithm: one Lua script per check prunes entries older than `windowMs`,
 * counts the survivors, and adds the new entry only when the count is below
 * `limit`. Redis runs a script atomically, so concurrent callers on any
 * number of app instances cannot all observe the same count and all pass
 * (PK55-005). A Redis failure throws; callers fail closed.
 *
 * Why sorted sets (vs. a fixed-window counter): a fixed window resets
 * sharply, letting `2×limit` requests through at the boundary. The
 * sliding window smooths that — the count always reflects "the last
 * `windowMs` ms", not "since the bucket epoch".
 *
 * Per-IP and per-user limits are *independent* by design (different
 * `scope` strings). The router calls `check` once per identity.
 */

export type LimitConfig = {
  /** Max requests permitted within the window. */
  limit: number;
  /** Window size in milliseconds. */
  windowMs: number;
};

export type LimitResult = {
  ok: boolean;
  remaining: number;
  /** Wall-clock ms until the next request slot frees up (0 if `ok`). */
  retryAfterMs: number;
};

/**
 * Apply one sliding-window check. Returns `ok: false` and a retry-after
 * hint when the bucket is full; callers translate that into a
 * `TRPCError({ code: "TOO_MANY_REQUESTS", message: ctx.t("tooManyRequests") })`.
 */
export async function check(
  scope: string,
  id: string,
  cfg: LimitConfig,
  opts?: { redis?: RedisLike; now?: () => number },
): Promise<LimitResult> {
  // Dev/test escape hatch only. Read through the validated `env` (not raw
  // `process.env`) and NEVER honor the flag in production — a stray prod env
  // var must not silently switch off every app rate limit.
  if (env.RATE_LIMIT_DISABLED === "true" && env.NODE_ENV !== "production") {
    return { ok: true, remaining: cfg.limit, retryAfterMs: 0 };
  }
  const r = opts?.redis ?? getRedis();
  const now = opts?.now ? opts.now() : Date.now();
  const key = `rl:${scope}:${id}`;

  // The member is `now-suffix` so concurrent requests within the same
  // millisecond don't collide.
  const member = `${now}-${Math.random().toString(36).slice(2, 10)}`;
  const current = Number(
    await r.eval(
      SLIDING_WINDOW_SCRIPT,
      1,
      key,
      now,
      cfg.windowMs,
      cfg.limit,
      member,
      Math.ceil(cfg.windowMs / 1000) + 5,
    ),
  );
  if (!Number.isInteger(current) || current < 0) {
    // The oldest surviving entry tells us when a slot frees up. We
    // don't read it back, so estimate using the window length: the worst
    // case is `windowMs` from `now`. That's a small over-estimate but never
    // under-rejects.
    return {
      ok: false,
      remaining: 0,
      retryAfterMs: cfg.windowMs,
    };
  }
  return {
    ok: true,
    remaining: Math.max(0, cfg.limit - current - 1),
    retryAfterMs: 0,
  };
}

/**
 * Atomic prune + count + conditional add + TTL. Returns the count before the
 * add, or -1 when the window is full (nothing is added then). The marker
 * comment lets the in-memory stand-in recognise the script.
 */
const SLIDING_WINDOW_SCRIPT = `-- PREPKIT_SLIDING_WINDOW
local now = tonumber(ARGV[1])
local window_start = now - tonumber(ARGV[2])
redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', string.format('(%d', window_start))
local current = redis.call('ZCOUNT', KEYS[1], window_start, '+inf')
if current >= tonumber(ARGV[3]) then
  return -1
end
redis.call('ZADD', KEYS[1], now, ARGV[4])
redis.call('EXPIRE', KEYS[1], tonumber(ARGV[5]))
return current`;

/**
 * Trusted-proxy hop count used when `TRUSTED_PROXY_HOPS` is unset or
 * unparseable (env validation is skipped in unit tests and in
 * `SKIP_ENV_VALIDATION` builds, so `env.TRUSTED_PROXY_HOPS` can arrive as a
 * raw string or `undefined`). `1` matches `docker/nginx/nginx.conf`: exactly
 * one reverse proxy of ours in front of the app.
 */
export const DEFAULT_TRUSTED_PROXY_HOPS = 1;

function configuredTrustedProxyHops(): number {
  const n = Number(env.TRUSTED_PROXY_HOPS);
  return Number.isInteger(n) && n >= 0 ? n : DEFAULT_TRUSTED_PROXY_HOPS;
}

/**
 * Cheap shape gate — dotted-quad IPv4, or something colon-shaped (IPv6,
 * including the IPv4-mapped `::ffff:127.0.0.1` form Node reports for a
 * dual-stack socket). Not a full parser; it only has to keep junk out.
 */
const IP_SHAPE = /^(?:\d{1,3}(?:\.\d{1,3}){3}|[0-9a-fA-F:]*:[0-9a-fA-F:.]*)$/;
/** Longest possible textual IPv6 address, incl. an IPv4-mapped tail. */
const MAX_IP_LENGTH = 45;

/**
 * Sanity-check a forwarded address before it becomes part of a Redis key.
 * Strips an optional port (`1.2.3.4:5678`, `[2001:db8::1]:443`) and rejects
 * anything that isn't plausibly an address, so a caller can't inject or bloat
 * `rl:*` keys with a padded header value.
 */
function normalizeIp(raw: string | null | undefined): string | null {
  const trimmed = raw?.trim();
  if (!trimmed) return null;
  const bracketed = /^\[([^\]]*)\](?::\d+)?$/.exec(trimmed);
  const v =
    bracketed?.[1] ??
    // A single colon means `host:port` (IPv6 always has two or more).
    (trimmed.match(/:/g)?.length === 1
      ? trimmed.slice(0, trimmed.indexOf(":"))
      : trimmed);
  return v.length <= MAX_IP_LENGTH && IP_SHAPE.test(v) ? v : null;
}

/**
 * Resolve the caller's IP from forwarding headers, trusting ONLY the hops we
 * operate. Returns `null` when no address can be trusted; callers MUST treat
 * that as "no IP-scoped check" rather than a wildcard match.
 *
 * SECURITY: never trust the LEFT-most `X-Forwarded-For` entry. Our nginx sets
 * `X-Forwarded-For $proxy_add_x_forwarded_for`, which APPENDS the real peer to
 * whatever the client already sent — so `9.9.9.9, <real-ip>` means the left
 * value is attacker-supplied. Keying the limiter on it lets an attacker rotate
 * it per request for unlimited per-IP buckets, defeating the magic-link /
 * signup throttles (which have no per-user cap).
 *
 * The trust boundary is explicit configuration, not an assumption:
 * `TRUSTED_PROXY_HOPS` (default `DEFAULT_TRUSTED_PROXY_HOPS`) states how many
 * proxies of ours append to the chain. Only the entry that many positions from
 * the RIGHT is used; everything left of it is client-controlled.
 *
 * Note the deliberate absence of `cf-connecting-ip` / `fly-client-ip`
 * fallbacks: neither Cloudflare nor Fly fronts this deployment
 * (`docker/nginx/nginx.conf` is the edge), so honoring those headers would
 * just re-open the same spoofable path under a different name.
 */
export function clientIpFromHeaders(
  headers: Headers,
  opts?: { trustedProxyHops?: number },
): string | null {
  const hops = opts?.trustedProxyHops ?? configuredTrustedProxyHops();

  // No trusted proxy ⇒ the app is directly internet-facing and every
  // forwarding header is client-controlled. Fail closed.
  if (hops <= 0) return null;

  // Exactly one hop: nginx's `proxy_set_header X-Real-IP $remote_addr`
  // OVERWRITES whatever the client sent, so this header is precisely the peer
  // our edge saw. With more hops the innermost proxy overwrites it with the
  // *previous proxy's* address, so it is only authoritative at one hop.
  if (hops === 1) {
    const realIp = normalizeIp(headers.get("x-real-ip"));
    if (realIp) return realIp;
  }

  // Otherwise read `X-Forwarded-For` RIGHT-to-LEFT: the right-most `hops`
  // entries are the ones our own proxies appended, so index `length - hops` is
  // the address the OUTERMOST trusted proxy actually observed.
  const parts = (headers.get("x-forwarded-for") ?? "")
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  // A chain shorter than the configured hop count means the topology doesn't
  // match config (or the request skipped the edge). Don't guess.
  if (parts.length < hops) return null;
  return normalizeIp(parts[parts.length - hops]);
}
