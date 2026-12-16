/**
 * PrepKit access policy. Public pages need no session. Every member feature
 * needs a signed-in session and nothing else: there are no plans and no
 * usage tiers, only the abuse rate limits in `src/server/prepkit/rate-limits.ts`.
 *
 * A role is server data, read from `prepkit_member_roles`. It is never an
 * input. `admin` marks the account that seeded content is attributed to, and
 * `moderator` and `admin` may answer support requests by email.
 */
/** Due drills shown per UTC day; the member may change it in this range. */
export const DRILL_DAILY_CAP = { default: 5, min: 1, max: 10 } as const;
