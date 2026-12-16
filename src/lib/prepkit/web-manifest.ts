import ar from "@/../messages/ar.json";
import de from "@/../messages/de.json";
import en from "@/../messages/en.json";
import es from "@/../messages/es.json";
import fr from "@/../messages/fr.json";
import ja from "@/../messages/ja.json";
import ru from "@/../messages/ru.json";
import zh from "@/../messages/zh.json";
import type { Locale } from "@/lib/i18n/config";

const catalogs = { en, es, fr, de, ar, ru, zh, ja } as const;

/** Locale-aware install metadata; all visible copy comes from next-intl catalogs. */
export function prepkitWebManifest(locale: Locale) {
  return {
    name: "PrepKit",
    short_name: "PrepKit",
    description: catalogs[locale].prepkit.landing.meta.description,
    start_url: `/${locale}`,
    scope: "/",
    display: "standalone",
    background_color: "#F9FAFB",
    theme_color: "#0C6E64",
    lang: locale,
    dir: locale === "ar" ? "rtl" : "ltr",
    icons: [
      {
        src: "/brand/prepkit/app-192.png",
        sizes: "192x192",
        type: "image/png",
      },
      {
        src: "/brand/prepkit/app-512.png",
        sizes: "512x512",
        type: "image/png",
      },
      {
        src: "/brand/prepkit/maskable-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
      {
        src: "/brand/prepkit/icon-source.svg",
        sizes: "any",
        type: "image/svg+xml",
      },
    ],
  } as const;
}
