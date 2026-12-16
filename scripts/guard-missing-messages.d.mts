export const LOCALES: readonly string[];
export type CatalogIndex = {
  leaves: Set<string>;
  nodes: Set<string>;
  roots: Set<string>;
};
export const catalogIndex: (catalog: unknown) => CatalogIndex;
export const findMissingMessages: (
  file: string,
  source: string,
  index: CatalogIndex,
) => Array<{ file: string; line: number; key: string; kind: string }>;
export const isScannedSource: (file: string) => boolean;
export const scan: (root?: string) => string[];
