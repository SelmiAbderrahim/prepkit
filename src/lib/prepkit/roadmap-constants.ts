/**
 * Zod-free roadmap and guest-state constants (prompt 17), split out in
 * prompt 33 so browser leaves can import them without bundling the schema
 * library. `./roadmaps` re-exports every value.
 */
export const FAVORITE_TARGET_TYPES = [
  "listing",
  "company",
  "question",
  "roadmap",
] as const;
export type FavoriteTargetType = (typeof FAVORITE_TARGET_TYPES)[number];

export const GUEST_STATE_STORAGE_KEY = "prepkit:guest-state";
export const GUEST_STATE_SCHEMA_VERSION = 1 as const;
export const GUEST_STATE_MAX_FAVORITES = 500;
export const GUEST_STATE_MAX_ROADMAPS = 100;
export const GUEST_STATE_MAX_NODES = 500;
