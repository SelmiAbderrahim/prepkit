import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * A block that scrolls must take keyboard focus and have a name (WCAG 2.1.1,
 * axe `scrollable-region-focusable`). axe only reports it when the text is
 * wide or long enough to scroll, so the source is checked here.
 */
const blocks = fs
  .readdirSync(__dirname, { recursive: true, encoding: "utf8" })
  .filter((file) => file.endsWith(".tsx") && !file.endsWith(".test.tsx"))
  .flatMap((file) =>
    [
      ...fs
        .readFileSync(path.join(__dirname, file), "utf8")
        .matchAll(/<pre\b[\s\S]*?className="[^"]*"[\s\S]*?>/g),
    ]
      .map((match) => ({ file, tag: match[0] }))
      .filter(({ tag }) => /overflow(?:-[xy])?-(?:auto|scroll)/.test(tag)),
  );

describe("scrolling preformatted blocks", () => {
  it("finds the blocks", () => {
    expect(blocks.length).toBeGreaterThanOrEqual(3);
  });

  it.each(blocks)("$file takes keyboard focus and is named", ({ tag }) => {
    expect(tag).toContain("tabIndex={0}");
    expect(tag).toMatch(/aria-label(?:ledby)?=/);
  });
});
