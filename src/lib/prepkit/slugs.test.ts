import { describe, expect, it } from "vitest";

import { MAX_SLUG_LENGTH, RESERVED_SLUGS, slugify, uniqueSlug } from "./slugs";

describe("PrepKit slug policy", () => {
  it.each([
    ["Crème brûlée", "creme-brulee"],
    ["Привет мир", "privet-mir"],
    ["مقابلة برمجية", "mqblh-brmjyh"],
    ["中文 面试", "zhongwen-mianshi"],
    ["こんにちは 世界", "konnichiha-shijie"],
  ])("transliterates %s to ASCII", (input, expected) => {
    expect(slugify(input)).toBe(expected);
  });

  it("normalizes punctuation, compatibility characters, and empty input", () => {
    expect(slugify("  Full—Stack / C++  ")).toBe("full-stack-c");
    expect(slugify("---")).toBe("item");
  });

  it("bounds every generated slug without leaving a trailing hyphen", () => {
    for (let length = 0; length <= 240; length += 1) {
      const slug = slugify(`${"a".repeat(length)}---`);
      expect(slug.length).toBeLessThanOrEqual(MAX_SLUG_LENGTH);
      expect(slug).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
    }
  });

  it("keeps reserved route words out of the generated namespace", () => {
    for (const reserved of RESERVED_SLUGS) {
      expect(slugify(reserved)).toBe(`${reserved}-item`);
    }
  });

  it("uses deterministic, bounded collision suffixes", () => {
    const long = "a".repeat(MAX_SLUG_LENGTH + 20);
    const base = slugify(long);
    const occupied = new Set([base, `${base.slice(0, -2)}-2`]);

    expect(uniqueSlug(long, new Set())).toBe(base);
    expect(uniqueSlug(long, occupied)).toBe(`${base.slice(0, -2)}-3`);
    expect(uniqueSlug(long, occupied)).toHaveLength(MAX_SLUG_LENGTH);
  });
});
