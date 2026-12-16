// A guide sentence cut into what is drawn (prompt 71 P7.2, ported from Pulsy `lib/guide/text.ts`). PrepKit catalogs
// name a control inline with its own translated label (`<ui>Save</ui>`), so the chip always reads as the control in the
// reader's language. Cards draw a control as a `<bdi>` chip, the help pages as `<strong>`. Pure.

export type GuideTextPart =
  | { kind: "text"; text: string }
  /** A control, by its label. */
  | { kind: "ui"; text: string };

const UI = /<ui>([^<>]*)<\/ui>/g;

/** The `t.markup` tags that keep a control's marker in the text for `parseGuideText`. */
export const GUIDE_MARKUP = {
  ui: (chunks: string) => `<ui>${chunks}</ui>`,
} as const;

export function parseGuideText(text: string): GuideTextPart[] {
  const parts: GuideTextPart[] = [];
  let last = 0;
  for (const match of text.matchAll(UI)) {
    const at = match.index ?? 0;
    if (at > last) parts.push({ kind: "text", text: text.slice(last, at) });
    const label = (match[1] ?? "").trim();
    if (label) parts.push({ kind: "ui", text: label });
    last = at + match[0].length;
  }
  if (last < text.length) parts.push({ kind: "text", text: text.slice(last) });
  return parts;
}

/** The first control a sentence names (the away card names it when it did not appear). */
export function firstControl(text: string): string | null {
  return parseGuideText(text).find((part) => part.kind === "ui")?.text ?? null;
}

/** The text a reader reads, markers removed: for metadata, structured data, search and the live region. */
export function guidePlainText(text: string): string {
  return parseGuideText(text)
    .map((part) => part.text)
    .join("");
}
