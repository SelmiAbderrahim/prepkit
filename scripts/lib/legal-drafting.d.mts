export const DRAFTING_EN: RegExp;
export const DRAFTING_MARKERS: Record<string, RegExp>;
export const DRAFTING_WATCHED: ReadonlyArray<readonly [string, number]>;
export const sentenceCount: (text: string) => number;
export const draftingProblems: (
  locale: string,
  legal: unknown,
  english: unknown,
) => string[];
