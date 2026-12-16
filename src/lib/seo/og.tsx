/**
 * Shared brand framing for every `opengraph-image` route.
 *
 * WHY A SHARED MODULE: OG images are the one surface nobody looks at after
 * shipping — a per-route copy of the brand chrome drifts silently. Routes
 * supply *data* (eyebrow / title / subtitle / tiles); this module owns the
 * canvas, the mark, the palette and the type scale.
 *
 * EDGE CONSTRAINTS (`runtime = "edge"` in every route that uses this):
 *   - No `fs`, no local font files, no imported binary assets. The mark is
 *     inline SVG and the type is whatever `next/og` resolves — do not add a
 *     `fonts:` option that reads from disk.
 *   - satori (the renderer behind `next/og`) implements a flexbox subset:
 *     ANY element with more than one child MUST set `display: "flex"`
 *     explicitly, and there is no `gap` on text nodes — use margins.
 *   - Arabic MUST ship an explicit font (see `loadArabicFont`). `next/og`'s
 *     automatic Google-Fonts fallback picks Noto Sans/Naskh Arabic, whose
 *     required-ligature lookups crash its shaper with
 *     `lookupType: 5 - substFormat: 3 is not yet supported` on any text
 *     containing lam-alef ("لا") — i.e. on almost every Arabic sentence.
 *     Latin/Cyrillic/CJK are fine on the automatic fallback.
 */

import identity from "@/lib/prepkit/brand-identity.json";
import { ImageResponse } from "next/og";
import type { ReactElement } from "react";

import { type Locale, isRTL, siteConfig } from "./site";

/** Every OG image is the same 1200×630 canvas — the ratio X/LinkedIn crop to. */
export const OG_SIZE = { width: 1200, height: 630 } as const;
export const OG_CONTENT_TYPE = "image/png";

const INK = "#eff1f5";
const MUTED = "#a6abb7";
const ACCENT = "#64d8c5";
const CANVAS = "#090a0e";

/**
 * `og:image:alt` text. Localized by construction: callers pass an already
 * translated title, so no English leaks into the alt of a non-`en` page.
 */
export function ogAlt(title: string): string {
  return `${siteConfig.name} — ${title}`;
}

/**
 * Title type scale. Long translations (German compounds, Russian) overflow a
 * fixed 64px title on a 1200px canvas, so step down by length rather than
 * clipping — a truncated headline is worse than a smaller one.
 */
export function ogTitleSize(title: string): number {
  if (title.length > 58) return 46;
  if (title.length > 40) return 56;
  return 66;
}

function OgMark() {
  return (
    <svg
      aria-label={`${siteConfig.name} logo mark`}
      role="img"
      width="72"
      height="72"
      viewBox={identity.viewBox}
    >
      <path d={identity.path} fill={ACCENT} fillRule="evenodd" />
    </svg>
  );
}

export type OgTile = { name: string; price: string };

/** The per-route payload. Every string is already translated. */
export type OgContent = {
  /** Small accent line above the title (section name). */
  eyebrow: string;
  /** The headline. */
  title: string;
  /** One supporting line under the headline. */
  subtitle?: string;
  /** Optional SKU chips (the pricing image). Prices are pre-formatted. */
  tiles?: OgTile[];
  /** Optional bottom-left footnote (e.g. the currency note). */
  footnote?: string;
};

export type OgFrameProps = OgContent & {
  /** The locale being rendered — drives RTL alignment only. */
  locale: Locale;
};

/**
 * The brand canvas. Returns a satori-compatible element tree — the caller
 * wraps it in `new ImageResponse(...)` so tests can assert on the tree
 * without paying for a rasterisation.
 */
export function OgFrame({
  locale,
  eyebrow,
  title,
  subtitle,
  tiles,
  footnote,
}: OgFrameProps) {
  // satori has no `direction` support, so RTL is expressed as alignment:
  // the whole stack flips to the end edge and text aligns right.
  const rtl = isRTL(locale);
  const align = rtl ? "flex-end" : "flex-start";
  const textAlign = rtl ? "right" : "left";

  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        alignItems: align,
        background: CANVAS,
        color: INK,
        padding: "72px",
        fontSize: 32,
      }}
    >
      <div
        style={{
          display: "flex",
          flexDirection: rtl ? "row-reverse" : "row",
          alignItems: "center",
        }}
      >
        <OgMark />
        <div
          style={{
            display: "flex",
            fontSize: 44,
            fontWeight: 700,
            marginLeft: rtl ? 0 : 22,
            marginRight: rtl ? 22 : 0,
          }}
        >
          {siteConfig.name}
        </div>
      </div>

      <div
        style={{
          display: "flex",
          flexDirection: "column",
          alignItems: align,
          textAlign,
          maxWidth: 1000,
        }}
      >
        <div
          style={{
            display: "flex",
            fontSize: 26,
            fontWeight: 600,
            letterSpacing: 2,
            textTransform: "uppercase",
            color: ACCENT,
            marginBottom: 18,
          }}
        >
          {eyebrow}
        </div>
        <div
          style={{
            display: "flex",
            fontSize: ogTitleSize(title),
            fontWeight: 700,
            lineHeight: 1.15,
          }}
        >
          {title}
        </div>
        {subtitle ? (
          <div
            style={{
              display: "flex",
              marginTop: 22,
              fontSize: 30,
              lineHeight: 1.3,
              color: MUTED,
            }}
          >
            {subtitle}
          </div>
        ) : null}
      </div>

      <div
        style={{
          display: "flex",
          flexDirection: rtl ? "row-reverse" : "row",
          alignItems: "center",
          flexWrap: "wrap",
        }}
      >
        {(tiles ?? []).map((tile) => (
          <div
            key={tile.name}
            style={{
              display: "flex",
              flexDirection: "column",
              alignItems: align,
              textAlign,
              border: "2px solid #1e293b",
              borderRadius: 14,
              padding: "14px 22px",
              marginLeft: rtl ? 14 : 0,
              marginRight: rtl ? 0 : 14,
            }}
          >
            <div style={{ display: "flex", fontSize: 22, color: MUTED }}>
              {tile.name}
            </div>
            <div style={{ display: "flex", fontSize: 34, fontWeight: 700 }}>
              {tile.price}
            </div>
          </div>
        ))}
        {footnote ? (
          <div style={{ display: "flex", fontSize: 24, color: MUTED }}>
            {footnote}
          </div>
        ) : null}
      </div>
    </div>
  );
}

/** Every string that gets rasterised — i.e. the glyph set a font must cover. */
export function ogText(content: OgContent): string {
  return [
    siteConfig.name,
    content.eyebrow,
    content.title,
    content.subtitle ?? "",
    content.footnote ?? "",
    ...(content.tiles ?? []).flatMap((t) => [t.name, t.price]),
  ].join(" ");
}

export type OgFont = {
  name: string;
  data: ArrayBuffer;
  weight: 400 | 500 | 600 | 700;
  style: "normal";
};

/**
 * Cairo is the one widely-available Arabic family whose GSUB tables the
 * bundled shaper can actually execute (Noto Sans/Naskh Arabic crash it).
 * The `text=` parameter makes Google return a subset covering only the
 * characters on this card — ~10KB per weight instead of ~130KB, which is
 * what keeps this affordable inside an edge bundle's fetch budget.
 */
export const ARABIC_FONT_FAMILY = "Cairo";

/** Per-process memo: the same card is rasterised once per build, but the
 * pricing/use-case sets repeat identical strings across locales. */
const fontCache = new Map<string, OgFont[]>();

export async function loadArabicFont(text: string): Promise<OgFont[]> {
  const cached = fontCache.get(text);
  if (cached) return cached;

  const url = `https://fonts.googleapis.com/css2?family=${ARABIC_FONT_FAMILY}:wght@400;700&text=${encodeURIComponent(text)}`;
  // A modern user-agent gets woff2 back, which satori cannot parse. This
  // deliberately generic UA is what makes Google serve TrueType.
  const css = await fetch(url, {
    headers: { "user-agent": "Mozilla/5.0" },
  }).then((r) => r.text());

  const faces: OgFont[] = [];
  for (const block of css.split("@font-face")) {
    const src = block.match(/src:\s*url\((https:[^)]+)\)/)?.[1];
    if (!src) continue;
    const weight = block.includes("font-weight: 700") ? 700 : 400;
    const data = await fetch(src).then((r) => r.arrayBuffer());
    faces.push({ name: ARABIC_FONT_FAMILY, data, weight, style: "normal" });
  }
  fontCache.set(text, faces);
  return faces;
}

/**
 * Any Google Fonts family, subset to exactly `text` and served as TrueType
 * (satori cannot parse woff2). Used by cards that need a specific face,
 * such as the landing card's Inter and CJK fallbacks.
 */
export async function loadGoogleFont(
  family: string,
  text: string,
  weights: readonly number[] = [400, 700],
): Promise<OgFont[]> {
  const key = `${family}:${weights.join(",")}:${text}`;
  const cached = fontCache.get(key);
  if (cached) return cached;
  const url = `https://fonts.googleapis.com/css2?family=${encodeURIComponent(family)}:wght@${weights.join(";")}&text=${encodeURIComponent(text)}`;
  const css = await fetch(url, {
    headers: { "user-agent": "Mozilla/5.0" },
    signal: AbortSignal.timeout(5000),
  }).then((r) => r.text());
  const faces: OgFont[] = [];
  for (const block of css.split("@font-face")) {
    const src = block.match(/src:\s*url\((https:[^)]+)\)/)?.[1];
    const weight = Number(block.match(/font-weight:\s*(\d+)/)?.[1] ?? 400);
    if (!src) continue;
    const data = await fetch(src, { signal: AbortSignal.timeout(5000) }).then(
      (r) => r.arrayBuffer(),
    );
    faces.push({
      name: family,
      data,
      weight: weight as OgFont["weight"],
      style: "normal",
    });
  }
  fontCache.set(key, faces);
  return faces;
}

/** Fonts to hand satori, or `undefined` to use the automatic fallback. */
export async function ogFonts(
  locale: Locale,
  text: string,
): Promise<OgFont[] | undefined> {
  if (locale !== "ar") return undefined;
  try {
    const faces = await loadArabicFont(text);
    return faces.length > 0 ? faces : undefined;
  } catch {
    // Offline build: fall through to the automatic fallback, which the
    // guard in `renderOgImage` will catch if it crashes on shaping.
    return undefined;
  }
}

/**
 * Render a card to a PNG response.
 *
 * The rasterisation is awaited HERE on purpose. `ImageResponse` defers
 * rendering into the response stream, so a font/shaping failure would escape
 * any try/catch in the route and surface as a 500 (or a failed static
 * export). Buffering costs a few hundred KB per image — these are build-time
 * static assets — and buys a guaranteed brand card instead of a broken one.
 */
export async function renderOgImage(
  locale: Locale,
  content: OgContent,
): Promise<Response> {
  const fonts = await ogFonts(locale, ogText(content));
  try {
    const res = new ImageResponse(<OgFrame locale={locale} {...content} />, {
      ...OG_SIZE,
      ...(fonts ? { fonts } : {}),
    });
    const png = await res.arrayBuffer();
    return new Response(png, {
      headers: {
        "content-type": OG_CONTENT_TYPE,
        "cache-control": "public, immutable, no-transform, max-age=31536000",
      },
    });
  } catch {
    return new ImageResponse(<OgBrandCard />, { ...OG_SIZE });
  }
}

/** Text-free last resort: no translated copy, but never a broken card. */
function OgBrandCard(): ReactElement {
  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: CANVAS,
        color: INK,
        fontSize: 64,
        fontWeight: 700,
      }}
    >
      <OgMark />
      <div style={{ display: "flex", marginLeft: 24 }}>{siteConfig.name}</div>
    </div>
  );
}
