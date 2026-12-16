import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

import { describe, expect, it } from "vitest";

import { SHELL_BREADCRUMB_RULES, shellParentTarget } from "./shell";

/**
 * Prompt 70 P2-9 breadcrumb rule: a page below a sidebar section shows a
 * trail that starts at that section; a top-level section shows none. Every
 * member page file is classified, so a new page fails here
 * until someone decides which it is.
 */
const ROOT = "src/app/[locale]/(prepkit)";
const DELEGATES: Record<string, string> = {
  // These pages render a shared support view; the trail lives there.
  "member/support/new/page.tsx": "src/components/prepkit/support/pages.tsx",
  "member/support/[publicId]/page.tsx":
    "src/components/prepkit/support/pages.tsx",
};

function pages(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return pages(path);
    return name === "page.tsx" ? [relative(ROOT, path)] : [];
  });
}

const files = pages(join(ROOT, "member"));

describe("member breadcrumb rule (prompt 70 P2-9)", () => {
  it("classifies every member page, and nothing else", () => {
    expect(files.sort()).toEqual(Object.keys(SHELL_BREADCRUMB_RULES).sort());
  });

  it.each(files)("%s follows the rule", (file) => {
    const rule = SHELL_BREADCRUMB_RULES[file];
    if (!rule) throw new Error(`unclassified ${file}`);
    const source = readFileSync(join(ROOT, file), "utf8");
    if (rule === "section") {
      expect(source).not.toMatch(/Breadcrumb/);
      return;
    }
    if (rule === "exempt") {
      expect(source).toMatch(/notFound\(|redirect\(|MemberNotFound/);
      return;
    }
    const view = DELEGATES[file]
      ? readFileSync(DELEGATES[file], "utf8")
      : source;
    expect(view).toMatch(/SectionBreadcrumb\(/);
    expect(view).toContain(`area: "${rule.area}", id: "${rule.id}"`);
  });

  it("points each parent at its sidebar item and label", () => {
    expect(shellParentTarget({ area: "member", id: "interviews" })).toEqual({
      path: "/member/interviews",
      labelKey: "member.interviews",
    });
  });
});
