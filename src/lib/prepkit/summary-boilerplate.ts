import boilerplate from "../../../quality/summary-boilerplate.json";

/**
 * Prompt 64 P1-4: generic summary sentences ("A reading reference for
 * preparing technical explanations. Topics: …") say nothing about the
 * resource. A summary that starts with one, in any locale, is not shown:
 * the card and step show no summary line, and the detail page falls back to
 * the source description, or to nothing when that is generic too. The
 * records wait in `data/prepkit-seed/listing-summary-rewrite-queue.json`
 * for an editor's rewrite; `pnpm guard:summary-boilerplate` keeps new ones
 * out.
 */
const SENTENCES: readonly string[] = Object.values(
  boilerplate.sentences,
).flat();

export function isBoilerplateSummary(text: string | null | undefined) {
  const value = text?.trim();
  return Boolean(value && SENTENCES.some((s) => value.startsWith(s)));
}

/** The summary to show, or `null` when it is missing or generic. */
export function shownSummary(text: string | null | undefined): string | null {
  const value = text?.trim();
  return value && !isBoilerplateSummary(value) ? value : null;
}
