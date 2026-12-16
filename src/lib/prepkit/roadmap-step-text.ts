/**
 * Prompt 62 P1-30: roadmap step descriptions written by the ingestion
 * template (`nodeAnswer` in ingestion-parsers.ts) say only where a step
 * sits, e.g. "“AWS EC2” is a step under Compute in the Cloud Data
 * Engineering roadmap." or "The Cloud Data Engineering roadmap starts with
 * “Compute”." The page already shows that through its structure, so the
 * render hides that sentence. A trailing "It covers …" sentence lists real
 * sub-topics from the source and is kept. Any other text is a real
 * description and is returned unchanged. Stored data is never modified.
 */
const LOCATION_SENTENCE =
  /^(?:“[^”]+” is a step under .+? in the .+?\.|The .+? starts with “[^”]+”\.)(?:\s+(It covers .+))?$/s;

export function stepDescription(
  text: string | null | undefined,
): string | null {
  const value = text?.trim();
  if (!value) return null;
  const match = LOCATION_SENTENCE.exec(value);
  if (!match) return value;
  return match[1]?.trim() || null;
}
