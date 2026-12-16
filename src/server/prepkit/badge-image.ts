import "server-only";

import ar from "@/../messages/ar.json";
import de from "@/../messages/de.json";
import en from "@/../messages/en.json";
import es from "@/../messages/es.json";
import fr from "@/../messages/fr.json";
import ja from "@/../messages/ja.json";
import ru from "@/../messages/ru.json";
import zh from "@/../messages/zh.json";
import { localeConfigs, parseLocale } from "@/lib/i18n/config";
import {
  BADGE_HEIGHT,
  BADGE_THEMES,
  BADGE_WIDTH,
  type BadgeTheme,
} from "@/lib/prepkit/growth";

/**
 * The embeddable "Listed on PrepKit" badge image (prompt 41). A static,
 * script-free SVG in a light or dark theme with a localized label and an
 * accessible title. The link lives in the submitter's HTML snippet.
 */

const catalogs = { en, es, fr, de, ar, ru, zh, ja } as const;

const PALETTE: Record<
  BadgeTheme,
  { bg: string; border: string; text: string; muted: string; mark: string }
> = {
  light: {
    bg: "#ffffff",
    border: "#d4d4d8",
    text: "#18181b",
    muted: "#52525b",
    mark: "#18181b",
  },
  dark: {
    bg: "#18181b",
    border: "#52525b",
    text: "#fafafa",
    muted: "#d4d4d8",
    mark: "#fafafa",
  },
};

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function renderBadgeSvg(input: {
  theme: BadgeTheme;
  listedOn: string;
  alt: string;
  rtl: boolean;
  lang: string;
}): string {
  const color = PALETTE[input.theme];
  const markX = input.rtl ? BADGE_WIDTH - 32 : 12;
  const textX = input.rtl ? BADGE_WIDTH - 42 : 42;
  const anchor = input.rtl ? "end" : "start";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${BADGE_WIDTH}" height="${BADGE_HEIGHT}" viewBox="0 0 ${BADGE_WIDTH} ${BADGE_HEIGHT}" role="img" aria-label="${escapeXml(input.alt)}" lang="${input.lang}"><title>${escapeXml(input.alt)}</title><rect x="0.5" y="0.5" width="${BADGE_WIDTH - 1}" height="${BADGE_HEIGHT - 1}" rx="6" fill="${color.bg}" stroke="${color.border}"/><g fill="none" stroke="${color.mark}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="${markX}" y="10" width="20" height="20" rx="4"/><path d="M${markX + 5} 20.5l3.5 3.5 7-8"/></g><text x="${textX}" y="17" font-family="system-ui,-apple-system,Segoe UI,Arial,sans-serif" font-size="10" fill="${color.muted}" text-anchor="${anchor}"${input.rtl ? ' direction="rtl"' : ""}>${escapeXml(input.listedOn)}</text><text x="${textX}" y="31" font-family="system-ui,-apple-system,Segoe UI,Arial,sans-serif" font-size="14" font-weight="700" fill="${color.text}" text-anchor="${anchor}" direction="ltr" unicode-bidi="embed">PrepKit</text></svg>`;
}

export function badgeResponse(req: Request): Response {
  const url = new URL(req.url);
  const requested = url.searchParams.get("theme");
  const theme: BadgeTheme = (BADGE_THEMES as readonly string[]).includes(
    requested ?? "",
  )
    ? (requested as BadgeTheme)
    : "light";
  const locale = parseLocale(url.searchParams.get("locale"));
  const strings = (
    catalogs[locale].prepkit as unknown as {
      growth: { badge: { listedOn: string; alt: string } };
    }
  ).growth.badge;
  const svg = renderBadgeSvg({
    theme,
    listedOn: strings.listedOn,
    alt: strings.alt,
    rtl: localeConfigs[locale].dir === "rtl",
    lang: localeConfigs[locale].tag,
  });
  return new Response(svg, {
    headers: {
      "Content-Type": "image/svg+xml; charset=utf-8",
      "Cache-Control":
        "public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400",
      "Content-Security-Policy":
        "default-src 'none'; style-src 'unsafe-inline'",
      "Cross-Origin-Resource-Policy": "cross-origin",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
