import { z } from "zod";

import {
  FAVORITE_TARGET_TYPES,
  GUEST_STATE_MAX_FAVORITES,
  GUEST_STATE_MAX_NODES,
  GUEST_STATE_MAX_ROADMAPS,
  GUEST_STATE_SCHEMA_VERSION,
} from "./roadmap-constants";

export {
  FAVORITE_TARGET_TYPES,
  GUEST_STATE_SCHEMA_VERSION,
  GUEST_STATE_STORAGE_KEY,
  type FavoriteTargetType,
} from "./roadmap-constants";

export type RoadmapAttribution = {
  sourceUrl?: string;
  party?: string;
  notice?: string;
  licenseSnapshotHash?: string | null;
  acquisitionMethod?: "manual" | "git" | "github-api";
  contentHash?: string | null;
  modificationNote?: string;
  section?: "directory" | "share-alike";
};

const guestFavorite = z
  .object({
    targetType: z.enum(FAVORITE_TARGET_TYPES),
    targetId: z.string().uuid(),
  })
  .strict();

const guestProgress = z
  .object({
    roadmapId: z.string().uuid(),
    completedNodeIds: z.array(z.string().uuid()).max(GUEST_STATE_MAX_NODES),
  })
  .strict();

/** Browser-local payload accepted once immediately after authentication. */
export const guestState = z
  .object({
    version: z.literal(GUEST_STATE_SCHEMA_VERSION),
    favorites: z.array(guestFavorite).max(GUEST_STATE_MAX_FAVORITES),
    progress: z.array(guestProgress).max(GUEST_STATE_MAX_ROADMAPS),
  })
  .strict();

export type GuestState = z.infer<typeof guestState>;

export const ROADMAP_INDEX_LIMIT = 100;
