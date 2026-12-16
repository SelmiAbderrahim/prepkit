// The part of the live guide's device storage the eager bundle reads (prompt 71 P7.2, ported from Pulsy
// `lib/guide/launcher-storage.ts`): whether the launcher is shown, whether a guide waits to be resumed, the device's
// copy of the two saved preferences, and the sign-out sweep. It knows the shape of what is stored, never the list of
// guides: `storage.ts`, in the lazy bundle, validates every id before anything starts.
//
// Keys: `prepkit:guide:<memberId>:run|stopped|prefs` in localStorage (per member, so two people on one browser never
// see each other's progress). They hold only guide ids, step numbers and PrepKit paths (`location.ts`): never a key,
// an answer, a query or any other content. Every access is in try/catch.

export const GUIDE_STORAGE_PREFIX = "prepkit:guide:";

export type GuideStorageName = "run" | "stopped" | "prefs";

/** The localStorage key of one record of one member. */
export function guideStorageKey(
  userId: string,
  name: GuideStorageName,
): string {
  return `${GUIDE_STORAGE_PREFIX}${userId}:${name}`;
}

export function readStored(storage: () => Storage, key: string): unknown {
  try {
    const raw = storage().getItem(key);
    return raw === null ? null : (JSON.parse(raw) as unknown);
  } catch {
    // Storage refused, or a value this module did not write: nothing was kept.
    return null;
  }
}

export function writeStored(
  storage: () => Storage,
  key: string,
  value: unknown,
): void {
  try {
    if (value === null) storage().removeItem(key);
    else storage().setItem(key, JSON.stringify(value));
  } catch {
    // Private mode or a full quota: the guide runs without its memory.
  }
}

export const local = (): Storage => window.localStorage;

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Whether this device keeps a guide of this member to resume (a reload or a page change interrupted it). */
export function guideRunIsStored(userId: string): boolean {
  const value = readStored(local, guideStorageKey(userId, "run"));
  return isRecord(value) && typeof value.guide === "string";
}

/** Whether the launcher is shown, by the device's copy of the saved preference (on by default). */
export function readGuideLauncherShown(userId: string): boolean {
  const value = readStored(local, guideStorageKey(userId, "prefs"));
  return !isRecord(value) || value.launcher !== false;
}

/** The device's copy of the member's two saved preferences, as the server answered them. */
export function keepGuideSavedPrefs(
  userId: string,
  launcher: boolean,
  completed: readonly unknown[],
): void {
  writeStored(local, guideStorageKey(userId, "prefs"), {
    launcher,
    completed: completed.filter((id) => typeof id === "string"),
  });
}

/** Sign-out: every record of the guide on this device goes, for every member. */
export function clearGuideStorage(): void {
  try {
    const store = local();
    const keys: string[] = [];
    for (let index = 0; index < store.length; index += 1) {
      const key = store.key(index);
      if (key?.startsWith(GUIDE_STORAGE_PREFIX)) keys.push(key);
    }
    for (const key of keys) store.removeItem(key);
  } catch {
    // Storage refused: nothing was kept.
  }
}

/** Said on `window` when the launcher preference changes in this tab (the settings switch). */
export const GUIDE_LAUNCHER_EVENT = "pk-guide-launcher";

/** Keeps the launcher preference on this device and tells the mounted launcher at once. */
export function announceGuideLauncher(userId: string, launcher: boolean): void {
  const value = readStored(local, guideStorageKey(userId, "prefs"));
  const completed =
    isRecord(value) && Array.isArray(value.completed) ? value.completed : [];
  keepGuideSavedPrefs(userId, launcher, completed);
  window.dispatchEvent(
    new CustomEvent(GUIDE_LAUNCHER_EVENT, { detail: { launcher } }),
  );
}
