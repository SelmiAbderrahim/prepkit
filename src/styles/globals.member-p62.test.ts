import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

/**
 * Prompt 62 Phase 5 stylesheet and font contracts. jsdom applies neither
 * globals.css nor next/font, so these read the rules and the font options.
 */
const css = fs.readFileSync(path.resolve(__dirname, "./globals.css"), "utf8");

vi.mock("next/font/google", () => {
  const font = (options: { variable: string }) => ({
    variable: `var-${options.variable}`,
    options,
  });
  return { Inter: font, Noto_Sans_Arabic: font };
});

describe("member overview shortcuts (P2-1)", () => {
  it("keeps the Go to cards two to a row below 1280px", () => {
    const four = css.indexOf("repeat(4, minmax(0, 1fr))");
    expect(four).toBeGreaterThan(-1);
    const before = css.slice(0, four);
    const media = before.lastIndexOf("@media (min-width: 80rem)");
    const container = before.lastIndexOf("@container (min-width: 56rem)");
    expect(media).toBeGreaterThan(-1);
    // The four-column rule sits inside the 80rem media query.
    expect(container).toBeGreaterThan(media);
    expect(before.slice(media)).toContain(".pk-shortcuts-grid");
    expect(css).toMatch(
      /@container \(min-width: 30rem\) \{\s*\.pk-shortcuts-grid \{\s*grid-template-columns: repeat\(2, minmax\(0, 1fr\)\);/,
    );
  });
});

describe("Arabic font (P2-9)", () => {
  it("leads the Arabic stack with the Arabic webfont, before Inter and its fallbacks", () => {
    const block = css.match(/:lang\(ar\) \{([\s\S]*?)\}/)?.[1] ?? "";
    const stack = block.match(/--pk-font-sans:([^;]+);/)?.[1] ?? "";
    const flat = stack.replace(/\s+/g, " ").trim();
    expect(
      flat.startsWith(
        'var(--font-arabic, "Noto Sans Arabic"), var(--font-ui),',
      ),
    ).toBe(true);
    expect(block).toMatch(/--pk-leading-body: 1\.8;/);
  });

  it("loads only the Arabic subset, on demand, with nothing that can claim Latin text", async () => {
    const fonts = await import("@/lib/fonts");
    const arabic = fonts.arabicFont as unknown as {
      options: Record<string, unknown>;
    };
    expect(arabic.options).toMatchObject({
      subsets: ["arabic"],
      variable: "--font-arabic",
      display: "swap",
      preload: false,
      adjustFontFallback: false,
      fallback: [],
    });
    expect(fonts.fontVariables).toBe("var---font-ui var---font-arabic");
  });

  it("puts both font variables on the locale document root", () => {
    const layout = fs.readFileSync(
      path.resolve(__dirname, "../app/[locale]/layout.tsx"),
      "utf8",
    );
    expect(layout).toContain("className={fontVariables}");
  });
});
