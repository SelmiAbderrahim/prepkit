/** Versioned public policy inventory. Dates change only after a content review. */
export const LEGAL_EFFECTIVE_DATE = "2026-12-16";
/** Actual content edits, separate from the governing policy edition date. */
export function legalContentUpdatedAt(slug = ""): string {
  return !slug || isLegalSlug(slug) ? "2026-12-16" : LEGAL_EFFECTIVE_DATE;
}
export const LEGAL_VERSION = "2026-12-16.1";
export const SECURITY_EXPIRES = "2027-03-29T00:00:00Z";
export const LEGAL_PAGES = {
  terms: "legal",
  privacy: "legal",
  cookies: "legal",
  "acceptable-use": "legal",
  newsletter: "legal",
  "do-not-sell": "legal",
  "account-data": "legal",
  // Prompt 71 P2.3: who operates PrepKit (entity, register, address, host).
  "legal-notice": "legal",
  contact: "trust",
  editorial: "trust",
  "ai-policy": "trust",
  submissions: "trust",
  trademarks: "trust",
  accessibility: "trust",
  security: "trust",
  "sub-processors": "trust",
  takedown: "trust",
  sponsorship: "trust",
  byok: "trust",
  changelog: "trust",
  attribution: "openSource",
  "open-source": "openSource",
  about: "openSource",
} as const;
export type LegalSlug = keyof typeof LEGAL_PAGES;
export const legalSlugs = Object.keys(LEGAL_PAGES) as LegalSlug[];
export function isLegalSlug(value: string): value is LegalSlug {
  return Object.hasOwn(LEGAL_PAGES, value);
}
/** The policy links the root 404 shows (prompt 70 P1-2). */
export const NOT_FOUND_LEGAL_SLUGS = [
  "contact",
  "privacy",
  "terms",
] as const satisfies readonly LegalSlug[];
/** The policies every page keeps one click away; the rest are on /legal. */
export const SLIM_FOOTER_POLICIES = [
  "terms",
  "privacy",
  "cookies",
  "do-not-sell",
  "legal-notice",
] as const satisfies readonly LegalSlug[];
export function legalPath(slug: LegalSlug) {
  return `/legal/${slug}`;
}
