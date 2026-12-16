import "server-only";

import register from "../../../data/prepkit-seed/ai-policy-register.json";

/** The reviewed register explicitly distinguishes access dates from publication.
 * Normalize known imported access dates for display without rewriting evidence.
 * A later editorial publication date remains intact.
 */
export function policyPublicationDate(
  sourceUrl: string | null,
  date: string | null,
): string | null {
  if (!date) return null;
  const observationOnly = register.some(
    (row) =>
      row.sourceUrl === sourceUrl &&
      row.sourceDate === date.slice(0, 10) &&
      row.sourceDateBasis.startsWith("accessed"),
  );
  return observationOnly ? null : date;
}
