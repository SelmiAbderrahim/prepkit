export const valueSpecifiers: (source: string) => string[];
export const findViolations: (
  files?: string[],
) => Array<{ entry: string; reason: string }>;
