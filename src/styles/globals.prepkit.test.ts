import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { pkDisabledClass } from "@/components/prepkit/button";

/**
 * Prompt 62 shared UI foundations, checked at the stylesheet level: jsdom
 * does not apply globals.css, so these read the rules and tokens directly.
 */
const css = fs.readFileSync(path.resolve(__dirname, "./globals.css"), "utf8");

/** The PrepKit token block for a theme (`:root` or `.dark`). */
function pkTokens(theme: ":root" | ".dark"): Map<string, string> {
  const blocks = [
    ...css.matchAll(
      new RegExp(
        `\\n  ${theme.replace(".", "\\.")} \\{([\\s\\S]*?)\\n  \\}`,
        "g",
      ),
    ),
  ]
    .map((match) => match[1] ?? "")
    .filter((block) => block.includes("--pk-canvas"));
  expect(blocks).toHaveLength(1);
  const tokens = new Map<string, string>();
  for (const match of (blocks[0] ?? "").matchAll(/--(pk-[\w-]+):\s*([^;]+);/g))
    tokens.set(match[1] as string, (match[2] as string).trim());
  return tokens;
}

function hslTriplet(tokens: Map<string, string>, name: string): number[] {
  let value = tokens.get(name);
  const alias = value?.match(/^var\(--(pk-[\w-]+)\)$/);
  if (alias) value = tokens.get(alias[1] as string);
  const parts = value?.match(/^([\d.]+)\s+([\d.]+)%\s+([\d.]+)%$/);
  if (!parts) throw new Error(`--${name} is not an HSL triplet: ${value}`);
  return parts.slice(1).map(Number);
}

function luminance([h, s, l]: number[]): number {
  const sat = (s as number) / 100;
  const light = (l as number) / 100;
  const k = (n: number) => (n + (h as number) / 30) % 12;
  const a = sat * Math.min(light, 1 - light);
  const channel = (n: number) =>
    light - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
  const linear = (c: number) =>
    c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  return (
    0.2126 * linear(channel(0)) +
    0.7152 * linear(channel(8)) +
    0.0722 * linear(channel(4))
  );
}

function contrast(theme: ":root" | ".dark", fg: string, bg: string): number {
  const tokens = pkTokens(theme);
  const [a, b] = [
    luminance(hslTriplet(tokens, fg)),
    luminance(hslTriplet(tokens, bg)),
  ].sort((x, y) => y - x) as [number, number];
  return (a + 0.05) / (b + 0.05);
}

describe("SF.1 focus ring", () => {
  it("draws one 2px accent-token outline for every focus-visible element", () => {
    const rule = css.match(
      /:is\(\.pk-root, \[data-pk-portal\]\) :focus-visible,\s*\[data-pk-portal\]:focus-visible \{([^}]*)\}/,
    );
    expect(rule?.[1]).toContain("outline: 2px solid hsl(var(--pk-focus));");
    expect(rule?.[1]).toContain("outline-offset: 2px;");
    for (const theme of [":root", ".dark"] as const)
      expect(pkTokens(theme).get("pk-focus")).toBe("var(--pk-accent)");
  });

  it("never falls back to a raw colour such as the browser blue", () => {
    expect(css).not.toMatch(/--pk-focus:\s*212/);
    expect(css).not.toMatch(/rgb\(\s*11,\s*108,\s*218/);
  });

  it("keeps the ring at 3:1 or more against the canvas in both themes", () => {
    expect(contrast(":root", "pk-focus", "pk-canvas")).toBeGreaterThan(3);
    expect(contrast(".dark", "pk-focus", "pk-canvas")).toBeGreaterThan(3);
  });
});

describe("SF.2 disabled style", () => {
  it("uses ink-muted on sunken with a hairline, not opacity alone", () => {
    // Prompt 70 P1-1: the rule lives in the `.pk-disabled` component class;
    // prompt 70 P2-4 strengthened its boundary to `pk-line-strong` (3:1).
    expect(pkDisabledClass).toBe("pk-disabled");
    const rule =
      /\.pk-disabled:disabled:not\(\[aria-busy="true"\]\),\s*\.pk-disabled\[aria-disabled="true"\]:not\(\[aria-busy="true"\]\)\s*\{([^}]*)\}/.exec(
        css,
      )?.[1] ?? "";
    expect(rule).toMatch(/bg-pk-sunken/);
    expect(rule).toMatch(/text-pk-ink-muted/);
    expect(rule).toMatch(/border-pk-line-strong/);
    expect(rule).not.toMatch(/opacity/);
  });

  it("meets WCAG AA text contrast in both themes", () => {
    // Documented in docs/prepkit-design-system.md: 6.87:1 and 9.04:1.
    expect(contrast(":root", "pk-ink-muted", "pk-sunken")).toBeGreaterThan(6.8);
    expect(contrast(".dark", "pk-ink-muted", "pk-sunken")).toBeGreaterThan(9);
  });
});

describe("SF.4 details marker and select chevron", () => {
  it("hides the browser triangle and draws a token chevron", () => {
    expect(css).toMatch(/\.pk-root summary \{\s*list-style: none;/);
    expect(css).toMatch(
      /\.pk-root summary::-webkit-details-marker \{\s*display: none;/,
    );
    const marker = css.match(
      /\.pk-root summary:not\(\.list-none\)::before \{([^}]*)\}/,
    );
    expect(marker?.[1]).toContain("hsl(var(--pk-ink-muted))");
    expect(marker?.[1]).toContain("margin-inline-end");
  });

  // `list-none` inside `@apply` does not stop the token chevron: the rule looks
  // at the class on the element, so a summary styled that way drew two markers.
  it.each([
    ["components/prepkit/shell/footer-group.tsx", 2],
    ["components/prepkit/facet-rail-form.tsx", 1],
    ["components/prepkit/listing-card-view.tsx", 1],
  ])("keeps the token chevron off the summaries of %s", (file, count) => {
    const source = fs.readFileSync(path.resolve(__dirname, "..", file), "utf8");
    const summaries = source.match(/<summary\b[^>]*>/g) ?? [];
    expect(summaries).toHaveLength(count);
    for (const summary of summaries) expect(summary).toMatch(/\blist-none\b/);
  });

  it("mirrors the closed chevron in RTL and turns it down when open", () => {
    expect(css).toMatch(
      /\[dir="rtl"\] \.pk-root summary:not\(\.list-none\)::before,[^{]*\{\s*transform: rotate\(135deg\);/,
    );
    expect(css).toMatch(
      /details\[open\] > summary:not\(\.list-none\)::before \{\s*transform: rotate\(45deg\);/,
    );
  });

  it("replaces the native select arrow with a token chevron at the inline end", () => {
    const select = css.match(
      /\.pk-root select:not\(\[multiple\]\):not\(\[size\]\) \{([^}]*)\}/,
    );
    expect(select?.[1]).toContain("appearance: none;");
    expect(select?.[1]).toContain("padding-inline-end");
    expect(select?.[1]).toContain("hsl(var(--pk-ink-muted))");
    expect(select?.[1]).toContain("right 1.25rem center");
    expect(css).toMatch(
      /\[dir="rtl"\] \.pk-root select[^{]*\{\s*background-position: left/,
    );
  });
});

describe("SF.6 toast placement", () => {
  const region = css.match(/\.pk-toast-region \{([^}]*)\}/)?.[1] ?? "";

  it("anchors toasts to the inline-end bottom corner with logical properties", () => {
    expect(region).toContain("position: fixed;");
    expect(region).toContain("inset-inline-end: var(--pk-toast-gap);");
    expect(region).toContain("align-items: end;");
    expect(region).not.toMatch(
      /(^|[\s;])(left|right|margin-left|margin-right):/,
    );
  });

  it("lifts toasts above the member tab bar and keeps them clear of the sidebar", () => {
    expect(region).toContain(
      "inset-block-end: calc(var(--pk-sticky-bottom) + var(--pk-toast-gap));",
    );
    expect(region).toContain("var(--pk-sidebar-width)");
    expect(css).toMatch(
      /@media \(max-width: 1023\.98px\) \{\s*:root:has\(\[data-pk-bottom-bar\]\) \{\s*--pk-sticky-bottom: calc\(3\.5rem/,
    );
    expect(css).toMatch(
      /:root:has\(\[data-pk-sidebar\]\[data-collapsed="false"\]\) \{\s*--pk-sidebar-width: 16rem;/,
    );
  });

  it("marks the shell bars that publish those sizes", () => {
    const read = (file: string) =>
      fs.readFileSync(path.resolve(__dirname, "..", file), "utf8");
    expect(read("components/prepkit/shell/member-shell.tsx")).toContain(
      'data-pk-bottom-bar="tabs"',
    );
    expect(read("components/prepkit/shell/member-sidebar.tsx")).toContain(
      "data-pk-sidebar",
    );
  });
});

describe("decorative mask icons", () => {
  /** Source Tailwind scans for class names (`tailwind.config.ts`). */
  const scanned = ["app", "components", "lib"]
    .flatMap((root) =>
      fs
        .readdirSync(path.resolve(__dirname, "..", root), {
          recursive: true,
          encoding: "utf8",
        })
        .map((file) => path.resolve(__dirname, "..", root, file)),
    )
    .filter((file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file))
    .map((file) => fs.readFileSync(file, "utf8"))
    .join("\n");
  const icons = [
    ...new Set([...css.matchAll(/\.(pk-icon-[a-z-]+) \{/g)].map((m) => m[1]!)),
  ];

  it("never builds an icon class from pieces", () => {
    // Tailwind would not emit the rule, and the icon shows as a solid square.
    expect(scanned).not.toMatch(/pk-icon-\$\{/);
  });

  it.each(icons)("%s is written out where Tailwind can see it", (name) => {
    expect(scanned).toMatch(new RegExp(`${name}(?![a-z-])`));
  });
});
