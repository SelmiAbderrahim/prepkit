// Prompt 71 P7.2, ported from Pulsy `lib/guide/bridge.ts`. The live guide's small bridge (decision 16): with the launcher, the only part in the entry chunk. Anything of the
// dashboard asks for a guide or for the picker through it; the runtime, the catalogue and the words load when the first
// request comes. A page that must not show the launcher hides it through it.
import { useEffect, useSyncExternalStore } from "react";
import type { GuideStartSource, LiveGuideId } from "./ids";

export type GuideRequest =
  | {
      type: "start";
      guide: LiveGuideId;
      source: GuideStartSource;
      fromStep?: number;
    }
  | { type: "pick" };

type Listener = () => void;

let pending: GuideRequest | null = null;
let hidden = 0;
let busy = false;
const listeners = new Set<Listener>();
const emit = () => {
  for (const listener of [...listeners]) listener();
};
const subscribe = (listener: Listener) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

// The printable keys typed between the press on the launcher and the picker's first drawing (its chunk may still be
// loading), kept for its field; `null` when none are kept. A shortcut and a key typed in a field stay the page's.
let typed: string[] | null = null;
const keep = (event: KeyboardEvent): void => {
  if (
    typed &&
    !event.metaKey &&
    !(event.ctrlKey && !event.altKey) &&
    [...event.key].length === 1 &&
    !(event.target as Element | null)?.closest?.(
      "input,textarea,select,[contenteditable]",
    )
  ) {
    event.preventDefault();
    typed.push(event.key);
  }
};

/** The keys typed since the press, in order; from then on none is kept. The picker's field takes them when first drawn. */
export function takeGuideTypedKeys(): string {
  const keys = typed ? typed.join("") : "";
  typed = null;
  document.removeEventListener("keydown", keep, true);
  return keys;
}

/** Keeps no more keys and forgets them: the picker closed, failed to load, or a guide was asked for instead. */
export const stopGuideTypeAhead: () => void = takeGuideTypedKeys;

/** Starts a guide (the palette's "Guides" group, a deep link, the overview, the next guide). */
export function requestGuide(
  guide: LiveGuideId,
  source: GuideStartSource,
  fromStep?: number,
): void {
  stopGuideTypeAhead();
  pending = { type: "start", guide, source, fromStep };
  emit();
}

/** Opens the picker (the launcher, the Help page): the keys typed until its field is drawn are kept for it. */
export function requestGuidePicker(): void {
  typed = [];
  document.addEventListener("keydown", keep, true);
  pending = { type: "pick" };
  emit();
}

/** The request waiting for the runtime; the runtime takes it once loaded. */
export function useGuideRequest(): GuideRequest | null {
  return useSyncExternalStore(
    subscribe,
    () => pending,
    () => null,
  );
}

export function takeGuideRequest(): GuideRequest | null {
  const request = pending;
  pending = null;
  if (request) emit();
  return request;
}

/** The runtime says whether a guide runs or its picker or done card shows: the launcher is not drawn then. */
export function setGuideBusy(next: boolean): void {
  if (next === busy) return;
  busy = next;
  if (!next) stopGuideTypeAhead();
  emit();
}

export function useGuideBusy(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => busy,
    () => false,
  );
}

/** Hides the launcher while the calling component is mounted and `active` (the bulk toolbar, a full-screen flow). */
export function useHideGuideLauncher(active = true): void {
  useEffect(() => {
    if (!active) return undefined;
    hidden += 1;
    emit();
    return () => {
      hidden = Math.max(0, hidden - 1);
      emit();
    };
  }, [active]);
}

export function useGuideLauncherHidden(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => hidden > 0,
    () => false,
  );
}

/** A guide as the Cmd/Ctrl+K palette lists it: its title, the words it is found by, and how it starts. */
export interface GuideSearchRow {
  id: LiveGuideId;
  title: string;
  keywords: readonly string[];
}

/** Loads the rows; the palette calls it when it first opens. Provided by the guide mount. */
export type GuideSearchLoader = () => Promise<{
  heading: string;
  rows: GuideSearchRow[];
}>;

let searchLoader: GuideSearchLoader | null = null;

export function provideGuideSearch(loader: GuideSearchLoader | null): void {
  searchLoader = loader;
  emit();
}

/** The mount may hydrate after the palette opened: the palette follows it. */
export function useGuideSearchLoader(): GuideSearchLoader | null {
  return useSyncExternalStore(
    subscribe,
    () => searchLoader,
    () => null,
  );
}

/** For tests: back to nothing asked, nothing hidden, nothing running. */
export function resetGuideBridge(): void {
  stopGuideTypeAhead();
  pending = null;
  hidden = 0;
  busy = false;
  searchLoader = null;
  emit();
}
