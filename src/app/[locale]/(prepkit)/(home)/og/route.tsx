import { getTranslations, setRequestLocale } from "next-intl/server";
import { ImageResponse } from "next/og";

import { type Locale, parseLocale } from "@/lib/i18n/config";
import identity from "@/lib/prepkit/brand-identity.json";
import {
  LANDING_HERO_MODE,
  LANDING_SAMPLE_REPORTS,
  RUBRIC_SCORE_MAX,
} from "@/lib/prepkit/landing";
import { PREPKIT_BRAND_NAME } from "@/lib/prepkit/shell";
import { ARABIC_FONT_FAMILY, type OgFont, loadGoogleFont } from "@/lib/seo/og";
import { isRTL } from "@/lib/seo/site";

export const revalidate = 3600;

const size = { width: 1200, height: 630 };
const contentType = "image/png";

/** The landing's dark theme (`globals.css` `.dark` tokens) as hex for satori. */
const canvas = "#090a0e";
const surface = "#101218";
const raised = "#15171e";
const ink = "#eff1f5";
const muted = "#a6abb7";
const line = "#22252e";
const accent = "#64d8c5";
const accentInk = "#04241f";

/** Script faces after Inter, for glyphs Inter does not cover. */
const SCRIPT_FAMILY: Partial<Record<Locale, string>> = {
  ar: ARABIC_FONT_FAMILY,
  zh: "Noto Sans SC",
  ja: "Noto Sans JP",
};

/**
 * Inter for Latin and Cyrillic, plus the locale's script face, each subset
 * to exactly the card's text. Any fetch failure falls back to satori's
 * default face rather than failing the image.
 */
async function landingOgFonts(
  locale: Locale,
  text: string,
): Promise<OgFont[] | undefined> {
  try {
    const script = SCRIPT_FAMILY[locale];
    const faces = await Promise.all([
      loadGoogleFont("Inter", text, [400, 600, 700]),
      script ? loadGoogleFont(script, text, [400, 700]) : Promise.resolve([]),
    ]);
    const fonts = faces.flat();
    return fonts.length > 0 ? fonts : undefined;
  } catch {
    return undefined;
  }
}

/** Text-free last resort: never a broken card when a font cannot shape the copy. */
function BrandOnlyCard() {
  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: canvas,
      }}
    >
      <svg
        width="120"
        height="120"
        viewBox={identity.viewBox}
        aria-hidden="true"
      >
        <path d={identity.path} fill={accent} fillRule="evenodd" />
      </svg>
    </div>
  );
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ locale: string }> },
) {
  const locale = parseLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "prepkit.landing" });
  const i = await getTranslations({ locale, namespace: "prepkit.interview" });
  const rows = LANDING_SAMPLE_REPORTS[LANDING_HERO_MODE]
    .filter((row) => row.score !== null)
    .map((row) => ({
      label: i(`rubric.${row.criterion}`),
      score: row.score ?? 0,
    }));
  const copy = {
    title: t("meta.ogTitle"),
    eyebrow: t("hero.eyebrow"),
    footer: t("meta.ogFooter"),
    sample: t("meta.ogSample"),
    report: t("demo.report"),
    evidence: t("demo.evidence"),
  };
  const rtl = isRTL(locale);
  const text = [
    PREPKIT_BRAND_NAME,
    ...Object.values(copy),
    ...rows.map((row) => row.label),
    "0123456789/",
  ].join("");
  const fonts = await landingOgFonts(locale, text);

  // Rasterize here rather than in the stream so a shaping failure falls back
  // to a brand-only card instead of a broken response.
  try {
    const response = new ImageResponse(
      <Card rtl={rtl} copy={copy} rows={rows} />,
      { ...size, ...(fonts ? { fonts } : {}) },
    );
    const png = await response.arrayBuffer();
    return new Response(png, {
      headers: {
        "content-type": contentType,
        "cache-control": "public, immutable, no-transform, max-age=31536000",
      },
    });
  } catch {
    return new ImageResponse(<BrandOnlyCard />, size);
  }
}

function Card({
  rtl,
  copy,
  rows,
}: {
  rtl: boolean;
  copy: {
    title: string;
    eyebrow: string;
    footer: string;
    sample: string;
    report: string;
    evidence: string;
  };
  rows: { label: string; score: number }[];
}) {
  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        background: canvas,
        backgroundImage: `radial-gradient(70% 80% at ${rtl ? "15%" : "85%"} 10%, rgba(100,216,197,0.18), transparent 70%)`,
        color: ink,
        fontFamily: "Inter",
        // satori lays out flex rows left to right whatever `direction`
        // says, so RTL mirrors the row and aligns the text column itself.
        flexDirection: rtl ? "row-reverse" : "row",
        position: "relative",
        padding: "64px 72px",
        gap: 48,
      }}
    >
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          alignItems: rtl ? "flex-end" : "flex-start",
          textAlign: rtl ? "right" : "left",
          flex: 1,
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 14,
            direction: "ltr",
          }}
        >
          <svg
            width="40"
            height="40"
            viewBox={identity.viewBox}
            aria-hidden="true"
          >
            <path d={identity.path} fill={accent} fillRule="evenodd" />
          </svg>
          <span style={{ fontSize: 30, fontWeight: 700, color: ink }}>
            {PREPKIT_BRAND_NAME}
          </span>
        </div>
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            alignItems: rtl ? "flex-end" : "flex-start",
            gap: 22,
          }}
        >
          <span
            style={{
              display: "flex",
              fontSize: 20,
              color: muted,
              border: `1px solid ${line}`,
              borderRadius: 999,
              padding: "6px 16px",
            }}
          >
            {copy.eyebrow}
          </span>
          <span
            style={{
              fontSize: copy.title.length > 44 ? 56 : 64,
              fontWeight: 700,
              lineHeight: 1.05,
              letterSpacing: rtl ? 0 : -2,
              color: ink,
            }}
          >
            {copy.title}
          </span>
        </div>
        <span style={{ fontSize: 20, color: muted }}>{copy.footer}</span>
      </div>
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          width: 380,
          alignSelf: "center",
          background: surface,
          border: `1px solid ${line}`,
          borderRadius: 18,
          padding: 28,
          gap: 20,
          boxShadow: "0 30px 80px -20px rgba(0,0,0,0.6)",
        }}
      >
        <div
          style={{
            display: "flex",
            flexDirection: rtl ? "row-reverse" : "row",
            justifyContent: "space-between",
            alignItems: "center",
          }}
        >
          <span style={{ fontSize: 18, color: muted, fontWeight: 600 }}>
            {copy.report}
          </span>
          <span
            style={{
              fontSize: 15,
              color: "#f5c46b",
              border: "1px solid rgba(245,196,107,0.4)",
              borderRadius: 6,
              padding: "2px 10px",
            }}
          >
            {copy.sample}
          </span>
        </div>
        {rows.map((row) => (
          <div
            key={row.label}
            style={{ display: "flex", flexDirection: "column", gap: 10 }}
          >
            <div
              style={{
                display: "flex",
                flexDirection: rtl ? "row-reverse" : "row",
                justifyContent: "space-between",
                fontSize: 20,
              }}
            >
              <span style={{ fontWeight: 600 }}>{row.label}</span>
              <span style={{ color: accent, direction: "ltr" }}>
                {`${row.score}/${RUBRIC_SCORE_MAX}`}
              </span>
            </div>
            <div
              style={{
                display: "flex",
                height: 8,
                borderRadius: 8,
                background: raised,
              }}
            >
              <div
                style={{
                  width: `${(row.score / RUBRIC_SCORE_MAX) * 100}%`,
                  height: 8,
                  borderRadius: 8,
                  background: accent,
                  display: "flex",
                }}
              />
            </div>
          </div>
        ))}
        <span
          style={{
            display: "flex",
            alignSelf: rtl ? "flex-end" : "flex-start",
            fontSize: 16,
            color: accentInk,
            background: accent,
            borderRadius: 999,
            padding: "4px 12px",
            fontWeight: 600,
          }}
        >
          {copy.evidence}
        </span>
      </div>
    </div>
  );
}
