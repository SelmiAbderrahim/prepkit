export const PLACEHOLDER_PATTERN: RegExp;
export const findCatalogPlaceholders: (
  catalog: unknown,
  locale: string,
) => Array<{ locale: string; key: string }>;
export const isScannedSource: (file: string) => boolean;
export const findSourcePlaceholders: (
  file: string,
  source: string,
) => Array<{ file: string; line: number }>;
export const scan: (root?: string) => string[];
