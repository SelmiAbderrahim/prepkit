/**
 * Browser-only continuity for work done before sign-in (prompt 29).
 *
 * Active search filters, a favorites draft, and an interview draft survive
 * sign-in, refresh, session expiry, and resend. The magic link usually opens
 * in a new tab, so drafts use `localStorage` with a short expiry. Nothing
 * here is sent to a server by this module, and it refuses any value that
 * looks like a provider credential: BYOK keys belong only in
 * `sessionStorage` under the `prepkit.` prefix, which sign-out clears.
 */

/** Every PrepKit browser-storage key starts with this prefix. */
export const PREPKIT_STORAGE_PREFIX = "prepkit.";

const ANON_PREFIX = `${PREPKIT_STORAGE_PREFIX}anon.v1.`;

export const ANONYMOUS_STATE_KINDS = [
  "searchFilters",
  "favoritesDraft",
  "interviewDraft",
] as const;
export type AnonymousStateKind = (typeof ANONYMOUS_STATE_KINDS)[number];

export const ANONYMOUS_STATE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const ANONYMOUS_STATE_MAX_CHARS = 64 * 1024;

/** Per-tab email for the resend screen (sessionStorage only). */
export const SIGN_IN_EMAIL_KEY = `${PREPKIT_STORAGE_PREFIX}signIn.email`;

/** Fingerprints of links this browser already opened (localStorage). */
export const CONSUMED_LINKS_KEY = `${PREPKIT_STORAGE_PREFIX}signIn.consumed`;
const CONSUMED_LINKS_LIMIT = 20;

const SECRET_SHAPES = [
  /\bsk-[A-Za-z0-9_-]{16,}/,
  /\bBearer\s+[A-Za-z0-9._~+/-]{12,}/i,
  /\bAIza[0-9A-Za-z_-]{20,}/,
  /\bgh[pousr]_[A-Za-z0-9]{20,}/,
];

export function containsSecretShape(text: string): boolean {
  return SECRET_SHAPES.some((pattern) => pattern.test(text));
}

type StorageLike = Pick<
  Storage,
  "getItem" | "setItem" | "removeItem" | "key" | "length"
>;

type Options = {
  storage?: StorageLike | null;
  /** Same-tab mirror for the handoff (defaults to `sessionStorage`). */
  session?: StorageLike | null;
  now?: number;
};

function local(storage?: StorageLike | null): StorageLike | null {
  if (storage !== undefined) return storage;
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

function session(storage?: StorageLike | null): StorageLike | null {
  if (storage !== undefined) return storage;
  try {
    return typeof window === "undefined" ? null : window.sessionStorage;
  } catch {
    return null;
  }
}

type Envelope = { savedAt: number; value: unknown };

/** Save a key-free draft. Returns false when refused or storage fails. */
export function saveAnonymousState(
  kind: AnonymousStateKind,
  value: unknown,
  options: Options = {},
): boolean {
  const storage = local(options.storage);
  if (!storage) return false;
  let serialized: string;
  try {
    serialized = JSON.stringify({
      savedAt: options.now ?? Date.now(),
      value,
    } satisfies Envelope);
  } catch {
    return false;
  }
  if (serialized.length > ANONYMOUS_STATE_MAX_CHARS) return false;
  if (containsSecretShape(serialized)) return false;
  try {
    storage.setItem(`${ANON_PREFIX}${kind}`, serialized);
    return true;
  } catch {
    return false;
  }
}

/** Read a draft; expired or corrupt entries are removed and return null. */
export function readAnonymousState<T = unknown>(
  kind: AnonymousStateKind,
  options: Options = {},
): T | null {
  const storage = local(options.storage);
  if (!storage) return null;
  const key = `${ANON_PREFIX}${kind}`;
  try {
    const raw = storage.getItem(key);
    if (raw === null) return null;
    const parsed = JSON.parse(raw) as Partial<Envelope>;
    const now = options.now ?? Date.now();
    if (
      typeof parsed.savedAt !== "number" ||
      now - parsed.savedAt > ANONYMOUS_STATE_TTL_MS ||
      parsed.savedAt > now + 60_000
    ) {
      storage.removeItem(key);
      return null;
    }
    return (parsed.value ?? null) as T | null;
  } catch {
    try {
      storage.removeItem(key);
    } catch {
      // Storage is unavailable; nothing else to clean.
    }
    return null;
  }
}

/** Kinds that currently hold an unexpired draft. */
export function listAnonymousState(
  options: Options = {},
): AnonymousStateKind[] {
  return ANONYMOUS_STATE_KINDS.filter(
    (kind) => readAnonymousState(kind, options) !== null,
  );
}

/**
 * Clears a draft from every place a handoff may hold it: the cross-tab
 * envelope, the same-tab mirror, and this page's memory copy.
 */
export function clearAnonymousState(
  kind?: AnonymousStateKind,
  options: Options = {},
): void {
  const targets = [local(options.storage), session(options.session)];
  for (const item of kind ? [kind] : ANONYMOUS_STATE_KINDS) {
    memory.delete(item);
    for (const storage of targets) {
      try {
        storage?.removeItem(`${ANON_PREFIX}${item}`);
      } catch {
        // Ignore unavailable storage.
      }
    }
  }
}

// ── Handoff (prompt 61) ─────────────────────────────────────────────────────

/**
 * How far a handoff got: `saved` reaches other tabs (a magic link opens a
 * new tab), `tab` survives a same-tab navigation or refresh, `memory` only
 * a client-side navigation in this page. `refused` means the value is not
 * allowed anywhere (credential shape, size, not serializable);
 * `unavailable` means there is no browser at all.
 */
export type AnonymousHandoffResult =
  | "saved"
  | "tab"
  | "memory"
  | "refused"
  | "unavailable";

/** Page-memory fallback when both Web Storage surfaces refuse a write. */
const memory = new Map<AnonymousStateKind, string>();

function envelopeFor(value: unknown, now: number): string | null {
  try {
    const serialized = JSON.stringify({ savedAt: now, value });
    if (serialized === undefined) return null;
    if (serialized.length > ANONYMOUS_STATE_MAX_CHARS) return null;
    return containsSecretShape(serialized) ? null : serialized;
  } catch {
    return null;
  }
}

function openEnvelope(raw: string, now: number): unknown {
  const parsed = JSON.parse(raw) as Partial<Envelope>;
  if (
    typeof parsed.savedAt !== "number" ||
    now - parsed.savedAt > ANONYMOUS_STATE_TTL_MS ||
    parsed.savedAt > now + 60_000
  )
    return null;
  return parsed.value ?? null;
}

/**
 * Saves a key-free draft for the sign-in handoff: the expiring cross-tab
 * envelope, a same-tab `sessionStorage` mirror, and a page-memory copy when
 * neither storage accepts it. Every copy has the same expiry, size limit
 * and credential refusal as `saveAnonymousState`.
 */
export function saveAnonymousHandoff(
  kind: AnonymousStateKind,
  value: unknown,
  options: Options = {},
): AnonymousHandoffResult {
  if (typeof window === "undefined" && options.storage === undefined)
    return "unavailable";
  const serialized = envelopeFor(value, options.now ?? Date.now());
  if (!serialized) return "refused";
  const write = (storage: StorageLike | null) => {
    try {
      storage?.setItem(`${ANON_PREFIX}${kind}`, serialized);
      return Boolean(storage);
    } catch {
      return false;
    }
  };
  const shared = write(local(options.storage));
  const tab = write(session(options.session));
  if (shared || tab) memory.delete(kind);
  else memory.set(kind, serialized);
  return shared ? "saved" : tab ? "tab" : "memory";
}

/**
 * Reads a handoff from the cross-tab envelope, then the same-tab mirror,
 * then page memory. Expired or corrupt copies are removed on the way.
 */
export function readAnonymousHandoff<T = unknown>(
  kind: AnonymousStateKind,
  options: Options = {},
): T | null {
  const fromShared = readAnonymousState<T>(kind, options);
  if (fromShared !== null) return fromShared;
  const now = options.now ?? Date.now();
  const key = `${ANON_PREFIX}${kind}`;
  const tab = session(options.session);
  try {
    const raw = tab?.getItem(key) ?? null;
    if (raw !== null) {
      const value = openEnvelope(raw, now);
      if (value !== null) return value as T;
      tab?.removeItem(key);
    }
  } catch {
    try {
      tab?.removeItem(key);
    } catch {
      // Storage is unavailable; nothing else to clean.
    }
  }
  const held = memory.get(kind);
  if (held === undefined) return null;
  const value = openEnvelope(held, now);
  if (value === null) memory.delete(kind);
  return value as T | null;
}

/**
 * The member's opt-in "keep for this tab" provider key and a pending
 * OpenRouter connect. Only `interview-browser.ts` writes them.
 */
export const INTERVIEW_TAB_STORAGE_KEYS = [
  `${PREPKIT_STORAGE_PREFIX}byok.tab`,
  `${PREPKIT_STORAGE_PREFIX}byok.pkce`,
] as const;

/**
 * Remove only the kept provider key and a pending connect, for a session
 * that ended in another tab. Saved practice work stays for the return.
 */
export function clearInterviewTabKey(storage?: StorageLike | null): void {
  const target = session(storage);
  if (!target) return;
  try {
    for (const key of INTERVIEW_TAB_STORAGE_KEYS) target.removeItem(key);
    // Prompt 67: a job draft, a remembered resume and a drill answer in
    // progress belong to the session.
    const jobKeys: string[] = [];
    for (let index = 0; index < target.length; index += 1) {
      const key = target.key(index);
      if (
        key?.startsWith(`${PREPKIT_STORAGE_PREFIX}job.`) ||
        key?.startsWith(`${PREPKIT_STORAGE_PREFIX}drill.`)
      )
        jobKeys.push(key);
    }
    for (const key of jobKeys) target.removeItem(key);
  } catch {
    // Ignore unavailable storage.
  }
}

/**
 * Sign-out cleanup: remove every `prepkit.` key from sessionStorage,
 * including a provider key the member chose to keep for this tab.
 */
export function clearSessionScopedState(storage?: StorageLike | null): void {
  const target = session(storage);
  if (!target) return;
  try {
    const keys: string[] = [];
    for (let index = 0; index < target.length; index += 1) {
      const key = target.key(index);
      if (key?.startsWith(PREPKIT_STORAGE_PREFIX)) keys.push(key);
    }
    for (const key of keys) target.removeItem(key);
  } catch {
    // Ignore unavailable storage.
  }
}

export function rememberSignInEmail(
  email: string,
  storage?: StorageLike | null,
): void {
  try {
    session(storage)?.setItem(SIGN_IN_EMAIL_KEY, email);
  } catch {
    // Resend falls back to asking for the email again.
  }
}

export function readSignInEmail(storage?: StorageLike | null): string | null {
  try {
    return session(storage)?.getItem(SIGN_IN_EMAIL_KEY) ?? null;
  } catch {
    return null;
  }
}

function readConsumed(storage: StorageLike): string[] {
  try {
    const parsed = JSON.parse(storage.getItem(CONSUMED_LINKS_KEY) ?? "[]");
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === "string")
      : [];
  } catch {
    return [];
  }
}

export function markLinkConsumed(
  fingerprint: string,
  storage?: StorageLike | null,
): void {
  const target = local(storage);
  if (!target) return;
  const next = [
    fingerprint,
    ...readConsumed(target).filter((item) => item !== fingerprint),
  ].slice(0, CONSUMED_LINKS_LIMIT);
  try {
    target.setItem(CONSUMED_LINKS_KEY, JSON.stringify(next));
  } catch {
    // Ignore unavailable storage.
  }
}

export function wasLinkConsumed(
  fingerprint: string,
  storage?: StorageLike | null,
): boolean {
  const target = local(storage);
  return target ? readConsumed(target).includes(fingerprint) : false;
}
