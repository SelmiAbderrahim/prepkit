const UNIT_MS: Record<string, number> = {
  h: 60 * 60 * 1000,
  m: 60 * 1000,
  s: 1000,
};

/**
 * Parse a compact duration such as "1h30m", "45s" or "2h5s" into
 * milliseconds. Used for the timeouts in job runner config files.
 * Throws on input it cannot read.
 */
export function parseDuration(input: string): number {
  if (!/^(?:\d+[hms])+$/.test(input)) {
    throw new Error(`Unreadable duration: "${input}"`);
  }
  const pattern = /(\d+)([hms])/g;
  let total = 0;
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(input)) !== null) {
    total += Number(match[1]) * (UNIT_MS[match[2] ?? ""] ?? 0);
  }

  return total;
}
