import anyAscii from "any-ascii";

export const RESERVED_SLUGS = new Set([
  "admin",
  "api",
  "best",
  "interview",
  "roadmap",
]);

export const MAX_SLUG_LENGTH = 80;

export function slugify(value: string): string {
  const ascii =
    anyAscii(value)
      .toLowerCase()
      .normalize("NFKD")
      .replace(/\p{M}+/gu, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "item";
  const bounded = ascii.slice(0, MAX_SLUG_LENGTH).replace(/-+$/g, "");
  return RESERVED_SLUGS.has(bounded) ? `${bounded}-item` : bounded;
}

export function uniqueSlug(
  value: string,
  occupied: ReadonlySet<string>,
): string {
  const base = slugify(value);
  if (!occupied.has(base)) return base;
  let suffix = 2;
  let candidate: string;
  do {
    const suffixText = `-${suffix}`;
    candidate = `${base.slice(0, MAX_SLUG_LENGTH - suffixText.length).replace(/-+$/g, "")}${suffixText}`;
    suffix += 1;
  } while (occupied.has(candidate));
  return candidate;
}
