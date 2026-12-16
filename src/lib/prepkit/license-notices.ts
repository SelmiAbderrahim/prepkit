/**
 * Prompt 64 P1-5: a page prints each distinct license text once.
 *
 * Cards used to print their source's full notice (the MIT permission text
 * 22 times on one topic page). Now a card names its license and author and
 * links to `#<licenseNoticeId(notice)>`, and the page's "Licenses used on
 * this page" section prints every distinct license text once under that
 * id. Notices that differ only in their copyright lines (MIT for several
 * authors) share one entry: every copyright line is listed above the one
 * permission text, so each notice stays complete on the page. The id is
 * derived from the text, so a card and the section agree without passing
 * anything between them.
 */
export type NoticeSource = {
  notice?: string | null;
  license?: string | null;
  party?: string | null;
};

export type PageNotice = {
  id: string;
  /** Copyright lines of every notice in the group, in first-seen order. */
  copyrights: string[];
  /** The shared license text, as the first notice wrote it. */
  body: string;
  license: string | null;
  parties: string[];
};

const COPYRIGHT_LINE = /^(copyright\b|\(c\)|©)/i;
/** A bare license-name heading; the section names the license itself. */
const TITLE_LINE = /^(the\s+)?mit\s+license(\s*\(mit\))?$/i;

type Split = { copyrights: string[]; body: string; key: string };

function split(notice: string): Split {
  const lines = notice
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.trim());
  const copyrights = lines.filter((line) => COPYRIGHT_LINE.test(line));
  const rest = copyrights.length
    ? lines.filter(
        (line) => !COPYRIGHT_LINE.test(line) && !TITLE_LINE.test(line),
      )
    : lines;
  const body = rest
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  // Copies of one license differ in wrapping, case and a final period.
  const key = body
    .replace(/\s+/g, " ")
    .replace(/[.\s]+$/, "")
    .toLowerCase();
  // Nothing but copyright lines: keep the notice whole as its own text.
  if (!key) {
    const whole = lines.join("\n").trim();
    return { copyrights: [], body: whole, key: whole.replace(/\s+/g, " ") };
  }
  return { copyrights, body, key };
}

/** FNV-1a over the normalized license text: short, stable, dependency-free. */
function hash(text: string) {
  let value = 0x811c9dc5;
  for (const char of text) {
    value ^= char.codePointAt(0) as number;
    value = Math.imul(value, 0x01000193) >>> 0;
  }
  return value.toString(16).padStart(8, "0");
}

export function licenseNoticeId(notice: string): string {
  return `license-text-${hash(split(notice).key)}`;
}

/** Distinct license texts in first-seen order, with every copyright line
 * and party that uses each. */
export function pageLicenseNotices(
  sources: readonly NoticeSource[],
): PageNotice[] {
  const byId = new Map<string, PageNotice>();
  for (const source of sources) {
    if (!source.notice?.trim()) continue;
    const parts = split(source.notice);
    const id = `license-text-${hash(parts.key)}`;
    const entry = byId.get(id) ?? {
      id,
      copyrights: [],
      body: parts.body,
      license: source.license ?? null,
      parties: [],
    };
    for (const line of parts.copyrights)
      if (!entry.copyrights.includes(line)) entry.copyrights.push(line);
    const party = source.party?.trim();
    if (party && !entry.parties.includes(party)) entry.parties.push(party);
    byId.set(id, entry);
  }
  return [...byId.values()];
}

/** A roadmap card prints a notice only for a derived roadmap. */
export function roadmapNoticeSource(roadmap: {
  origin: "original" | "derived";
  license: string | null;
  attribution: { notice?: string | null; party?: string | null };
}): NoticeSource {
  return roadmap.origin === "derived"
    ? {
        notice: roadmap.attribution.notice,
        license: roadmap.license,
        party: roadmap.attribution.party,
      }
    : {};
}
