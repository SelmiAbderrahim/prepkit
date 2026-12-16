import { cn } from "@/lib/utils";
import { describe, expect, it } from "vitest";

describe("cn (tailwind-merge + clsx)", () => {
  it("merges class names", () => {
    expect(cn("px-2", "py-1")).toBe("px-2 py-1");
  });

  it("resolves conflicting Tailwind classes (last wins)", () => {
    expect(cn("px-2", "px-4")).toBe("px-4");
  });

  it("handles conditional and falsy values", () => {
    expect(cn("a", false && "b", undefined, "c")).toBe("a c");
  });
});
