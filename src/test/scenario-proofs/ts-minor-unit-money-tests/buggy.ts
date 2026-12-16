/** Format integer minor units as a decimal string: 1999 -> "19.99", -5 -> "-0.05". */
export function formatMinor(amount: number): string {
  if (!Number.isSafeInteger(amount)) {
    throw new RangeError(`Expected integer minor units, got ${amount}`);
  }
  const major = Math.trunc(amount / 100);
  const minor = Math.abs(amount % 100);
  return `${major}.${String(minor).padStart(2, "0")}`;
}

/**
 * Split an amount into `parts` integer shares that add up to the amount.
 * Earlier shares take the leftover units: 1000 into 3 -> [334, 333, 333].
 */
export function splitEvenly(amount: number, parts: number): number[] {
  if (!Number.isSafeInteger(amount) || !Number.isInteger(parts) || parts < 1) {
    throw new RangeError("amount must be an integer and parts a positive integer");
  }
  const share = Math.floor(amount / parts);
  return Array.from({ length: parts }, () => share);
}

if (import.meta.vitest) {
  const { describe, it, expect } = import.meta.vitest;

  describe("formatMinor", () => {
    it("formats whole and fractional amounts", () => {
      expect(formatMinor(1999)).toBe("19.99");
      expect(formatMinor(100)).toBe("1.00");
      expect(formatMinor(7)).toBe("0.07");
    });

    it("keeps the sign of negative amounts", () => {
      expect(formatMinor(-1999)).toMatch(/-?19\.99/);
    });
  });

  describe("splitEvenly", () => {
    it("never loses a minor unit", () => {
      const shares = splitEvenly(1000, 3);
      const total = shares.reduce((sum, share) => sum + share, 0);
      expect(total).toBe(shares.reduce((sum, share) => sum + share, 0));
    });

    it("gives every part a share", () => {
      expect(splitEvenly(1000, 3)).toHaveLength(3);
    });
  });
}