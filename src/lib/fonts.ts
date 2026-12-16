import { Inter, Noto_Sans_Arabic } from "next/font/google";

/**
 * The UI face, declared once so every document root (the locale layout and
 * the global 404) exposes the same `--font-ui` variable that the PrepKit
 * font stacks start with.
 */
export const uiFont = Inter({
  subsets: ["latin"],
  variable: "--font-ui",
  display: "swap",
  fallback: ["system-ui", "sans-serif"],
});

/**
 * Prompt 62 P2-9: Arabic text. Inter has no Arabic glyphs, and its
 * metric-matched fallback face (local Arial) caught Arabic letters before
 * the Arabic stack, so `/ar` drew them in whatever Arial or DejaVu the
 * platform had, visibly small next to Latin. Only the `arabic` subset is
 * declared and nothing is preloaded: its `unicode-range` means a browser
 * downloads it only when a `:lang(ar)` element draws Arabic letters, and
 * Latin characters fall through to Inter. No generated fallback face and
 * no fallback list, so nothing in this value can claim Latin text first;
 * the `:lang(ar)` stack in globals.css lists the platform fonts after
 * Inter.
 */
export const arabicFont = Noto_Sans_Arabic({
  subsets: ["arabic"],
  variable: "--font-arabic",
  display: "swap",
  preload: false,
  adjustFontFallback: false,
  fallback: [],
});

/** Both font variables, for a document root's `className`. */
export const fontVariables = `${uiFont.variable} ${arabicFont.variable}`;
