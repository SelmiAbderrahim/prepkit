import { LICENSE_REGISTRY, type LicenseId } from "./registries";

/**
 * Short official names for each registry license. License names are proper
 * names and keep their official English spelling in every locale; callers
 * render them with `lang="en"`. The full name comes from the registry.
 */
const SHORT_NAMES: Record<LicenseId, string> = {
  "cc-by-4.0": "CC BY 4.0",
  "cc-by-sa-4.0": "CC BY-SA 4.0",
  "cc-by-3.0": "CC BY 3.0",
  "cc0-1.0": "CC0 1.0",
  mit: "MIT License",
  "apache-2.0": "Apache 2.0",
  "wtfpl-2.0": "WTFPL 2.0",
  "non-redistributable": "Non-redistributable or unverified",
};

export type LicenseLabel = {
  id: string;
  /** Compact name for cards, selects and tables, e.g. "CC BY 4.0". */
  short: string;
  /** Full official name, e.g. "Creative Commons Attribution 4.0 International". */
  full: string;
  /** Canonical license page, when the registry knows one. */
  url: string | null;
};

/**
 * The single license-name map for public attribution,
 * so no surface shows a raw slug such as `cc-by-4.0`. An id missing from the
 * registry falls back to itself rather than inventing a name.
 */
export function licenseLabel(
  id: string | null | undefined,
): LicenseLabel | null {
  if (!id) return null;
  const entry = LICENSE_REGISTRY.find((item) => item.id === id);
  if (!entry) return { id, short: id, full: id, url: null };
  return {
    id,
    short: SHORT_NAMES[entry.id] ?? entry.displayName,
    full: entry.displayName,
    url: entry.licenseUrl ?? null,
  };
}

/** Full official name, or the id itself for an unregistered license. */
export const licenseName = (id: string | null | undefined): string =>
  licenseLabel(id)?.full ?? "";

/** Compact official name, or the id itself for an unregistered license. */
export const licenseShortName = (id: string | null | undefined): string =>
  licenseLabel(id)?.short ?? "";
