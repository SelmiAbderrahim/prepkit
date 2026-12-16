/**
 * Batched screen-reader announcements for streamed interviewer text (prompt 53).
 *
 * A provider streams tokens every few milliseconds. Writing each token into an
 * `aria-live` region makes screen readers restart or drop speech, so the
 * practice transcript keeps its log silent and a separate polite region reads
 * the reply in phrase-sized batches instead.
 *
 * The announcer receives the cumulative reply text and emits only the part not
 * yet announced. When the pending text contains a sentence or line end and the
 * text through that end has at least `minChars` characters, it is released and
 * the tail stays pending. All pending text is released when it grows past
 * `maxChars` or when `flushMs` passes after the first pending character.
 * `finish` releases whatever remains. Pure and timer-injectable for tests.
 */
export type BatchedAnnouncerOptions = {
  onFlush: (text: string) => void;
  flushMs?: number;
  minChars?: number;
  maxChars?: number;
  setTimer?: (callback: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
};

export type BatchedAnnouncer = {
  /** Offer the full reply so far; a non-extending text starts a new reply. */
  push: (fullText: string) => void;
  /** Announce any pending text now (stream finished or stopped). */
  finish: () => void;
  /** Drop pending text without announcing it (new session, unmount). */
  reset: () => void;
};

// Latin, CJK, and Arabic sentence ends, plus a line break.
const BOUNDARY = /[.!?。！？؟…\n]/gu;

function lastBoundary(text: string) {
  let end = -1;
  for (const match of text.matchAll(BOUNDARY)) end = match.index + 1;
  return end;
}

export function createBatchedAnnouncer({
  onFlush,
  flushMs = 1500,
  minChars = 24,
  maxChars = 280,
  setTimer = (callback, ms) => globalThis.setTimeout(callback, ms),
  clearTimer = (handle) =>
    globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>),
}: BatchedAnnouncerOptions): BatchedAnnouncer {
  let seen = "";
  let announced = 0;
  let timer: unknown = null;

  const stopTimer = () => {
    if (timer !== null) clearTimer(timer);
    timer = null;
  };
  const release = (end: number) => {
    const text = seen.slice(announced, end).trim();
    announced = end;
    if (text) onFlush(text);
  };
  const flush = () => {
    stopTimer();
    release(seen.length);
  };

  return {
    push(fullText) {
      if (!fullText.startsWith(seen)) {
        // A replaced reply (retry, regenerate) restarts the batch window.
        stopTimer();
        announced = 0;
      }
      seen = fullText;
      if (seen.length - announced >= maxChars) {
        flush();
        return;
      }
      const end = lastBoundary(seen.slice(announced));
      if (end >= minChars) {
        stopTimer();
        release(announced + end);
      }
      if (!seen.slice(announced).trim()) return;
      if (timer === null) timer = setTimer(flush, flushMs);
    },
    finish: flush,
    reset() {
      stopTimer();
      seen = "";
      announced = 0;
    },
  };
}
