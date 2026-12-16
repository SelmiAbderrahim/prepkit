/**
 * Browser storage for guest favorites and roadmap progress (prompt 33).
 *
 * The payload is the version 1 `prepkit:guest-state` contract from prompt 17
 * (`guestState` in `./roadmaps`). `isGuestState` mirrors that schema without
 * shipping zod to the browser; the server still validates with the schema.
 * Only the member-initiated sync sends it to
 * `roadmaps.mergeGuestState`; nothing here talks to a server. A payload
 * without a version is treated as version 0 and upgraded. An unknown future
 * version is left untouched and never sent.
 */
import {
  FAVORITE_TARGET_TYPES,
  type FavoriteTargetType,
  GUEST_STATE_MAX_FAVORITES,
  GUEST_STATE_MAX_NODES,
  GUEST_STATE_MAX_ROADMAPS,
  GUEST_STATE_SCHEMA_VERSION,
  GUEST_STATE_STORAGE_KEY,
} from "./roadmap-constants";
import type { GuestState } from "./roadmaps";

type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/** Fired on `window` after this tab changes the guest payload. */
export const GUEST_STATE_EVENT = "prepkit:guest-state-change";

export type GuestStateRead =
  | { kind: "ready"; state: GuestState }
  /** Written by a newer PrepKit; keep it and do not send it. */
  | { kind: "unsupported" }
  /** Storage is blocked (private mode, policy, quota). */
  | { kind: "unavailable" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasOnlyKeys(value: Record<string, unknown>, keys: string[]) {
  return Object.keys(value).every((key) => keys.includes(key));
}

function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID.test(value);
}

/** Browser-side mirror of the strict version 1 `guestState` schema. */
export function isGuestState(value: unknown): value is GuestState {
  if (
    !isRecord(value) ||
    !hasOnlyKeys(value, ["version", "favorites", "progress"]) ||
    value.version !== GUEST_STATE_SCHEMA_VERSION ||
    !Array.isArray(value.favorites) ||
    !Array.isArray(value.progress) ||
    value.favorites.length > GUEST_STATE_MAX_FAVORITES ||
    value.progress.length > GUEST_STATE_MAX_ROADMAPS
  )
    return false;
  const favoritesValid = value.favorites.every(
    (item) =>
      isRecord(item) &&
      hasOnlyKeys(item, ["targetType", "targetId"]) &&
      (FAVORITE_TARGET_TYPES as readonly unknown[]).includes(item.targetType) &&
      isUuid(item.targetId),
  );
  const progressValid = value.progress.every(
    (item) =>
      isRecord(item) &&
      hasOnlyKeys(item, ["roadmapId", "completedNodeIds"]) &&
      isUuid(item.roadmapId) &&
      Array.isArray(item.completedNodeIds) &&
      item.completedNodeIds.length <= GUEST_STATE_MAX_NODES &&
      item.completedNodeIds.every(isUuid),
  );
  return favoritesValid && progressValid;
}

export function emptyGuestState(): GuestState {
  return { version: GUEST_STATE_SCHEMA_VERSION, favorites: [], progress: [] };
}

function storageOrNull(storage?: StorageLike | null): StorageLike | null {
  if (storage !== undefined) return storage;
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function readGuestState(storage?: StorageLike | null): GuestStateRead {
  const target = storageOrNull(storage);
  if (!target) return { kind: "unavailable" };
  let raw: string | null;
  try {
    raw = target.getItem(GUEST_STATE_STORAGE_KEY);
  } catch {
    return { kind: "unavailable" };
  }
  if (raw === null) return { kind: "ready", state: emptyGuestState() };
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return { kind: "ready", state: emptyGuestState() };
  }
  if (value && typeof value === "object" && !("version" in value)) {
    const legacy = value as Partial<GuestState>;
    value = {
      version: GUEST_STATE_SCHEMA_VERSION,
      favorites: legacy.favorites ?? [],
      progress: legacy.progress ?? [],
    };
  }
  if (
    value &&
    typeof value === "object" &&
    (value as { version?: unknown }).version !== GUEST_STATE_SCHEMA_VERSION
  ) {
    return { kind: "unsupported" };
  }
  return {
    kind: "ready",
    state: isGuestState(value) ? value : emptyGuestState(),
  };
}

export function writeGuestState(
  state: GuestState,
  storage?: StorageLike | null,
): boolean {
  const target = storageOrNull(storage);
  if (!target) return false;
  if (!isGuestState(state)) return false;
  try {
    if (state.favorites.length === 0 && state.progress.length === 0)
      target.removeItem(GUEST_STATE_STORAGE_KEY);
    else target.setItem(GUEST_STATE_STORAGE_KEY, JSON.stringify(state));
  } catch {
    return false;
  }
  if (typeof window !== "undefined")
    window.dispatchEvent(new Event(GUEST_STATE_EVENT));
  return true;
}

export function isGuestFavorite(
  state: GuestState,
  targetType: FavoriteTargetType,
  targetId: string,
): boolean {
  return state.favorites.some(
    (item) => item.targetType === targetType && item.targetId === targetId,
  );
}

export function withGuestFavorite(
  state: GuestState,
  targetType: FavoriteTargetType,
  targetId: string,
  favorite: boolean,
): GuestState {
  const rest = state.favorites.filter(
    (item) => !(item.targetType === targetType && item.targetId === targetId),
  );
  return {
    ...state,
    favorites: favorite ? [...rest, { targetType, targetId }] : rest,
  };
}

export function guestCompletedNodes(
  state: GuestState,
  roadmapId: string,
): string[] {
  return (
    state.progress.find((item) => item.roadmapId === roadmapId)
      ?.completedNodeIds ?? []
  );
}

export function withGuestNode(
  state: GuestState,
  roadmapId: string,
  nodeId: string,
  completed: boolean,
): GuestState {
  const current = new Set(guestCompletedNodes(state, roadmapId));
  if (completed) current.add(nodeId);
  else current.delete(nodeId);
  const others = state.progress.filter((item) => item.roadmapId !== roadmapId);
  return {
    ...state,
    progress:
      current.size > 0
        ? [...others, { roadmapId, completedNodeIds: [...current].sort() }]
        : others,
  };
}

/** Number of saved items and completed steps a sync would send. */
export function guestItemCount(state: GuestState): number {
  return (
    state.favorites.length +
    state.progress.reduce((sum, item) => sum + item.completedNodeIds.length, 0)
  );
}

/**
 * Stable idempotency key for one payload. Sending the same payload twice
 * (double click, retry, second tab) replays the recorded merge instead of
 * adding anything again; a changed payload gets a new key.
 */
export function guestMergeRequestId(state: GuestState): string {
  const text = JSON.stringify({
    favorites: [...state.favorites]
      .map((item) => `${item.targetType}:${item.targetId}`)
      .sort(),
    progress: [...state.progress]
      .map((item) => `${item.roadmapId}:${[...item.completedNodeIds].sort()}`)
      .sort(),
  });
  // Two independent 32-bit FNV-1a lanes keep collisions negligible for a
  // single member's replay window without shipping a crypto dependency.
  let a = 0x811c9dc5;
  let b = 0x01000193;
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    a = Math.imul(a ^ code, 0x01000193) >>> 0;
    b = Math.imul(b ^ code, 0x5bd1e995) >>> 0;
  }
  return `guest-merge-${a.toString(16).padStart(8, "0")}${b
    .toString(16)
    .padStart(8, "0")}`;
}
