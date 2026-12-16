import { LocaleMessages } from "@/components/locale-messages";
import type { Metadata } from "next";
import {
  getMessages,
  getTranslations,
  setRequestLocale,
} from "next-intl/server";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import "../../styles/globals.css";
import { Providers } from "@/components/providers";
import { env } from "@/lib/env";
import { fontVariables } from "@/lib/fonts";
import { prepkitClientMessages } from "@/lib/i18n/client-messages";
import {
  type Locale,
  alternatesFor,
  isLocale,
  localeConfigs,
  parseLocale,
} from "@/lib/i18n/config";
import { NONCE_HEADER } from "@/lib/security/csp";
import { siteConfig } from "@/lib/seo/site";

/**
 * Locale-level fallback metadata. Every PrepKit page replaces the title,
 * description, alternates, and card through `prepkitMetadata`; this covers
 * any segment that declares none. Titles and descriptions are localized,
 * the host comes from `siteConfig.url`, and the icons are prompt 45's
 * PrepKit vector set.
 */
export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const locale = parseLocale((await params).locale);
  const t = await getTranslations({ locale, namespace: "prepkit.landing" });
  const description = t("meta.description");
  return {
    metadataBase: new URL(siteConfig.url),
    verification: {
      google: env.PREPKIT_GOOGLE_SITE_VERIFICATION,
      other: env.PREPKIT_BING_SITE_VERIFICATION
        ? { "msvalidate.01": env.PREPKIT_BING_SITE_VERIFICATION }
        : undefined,
    },
    title: { default: siteConfig.name, template: `%s · ${siteConfig.name}` },
    description,
    applicationName: siteConfig.name,
    authors: [{ name: siteConfig.name }],
    alternates: alternatesFor("/", locale),
    icons: {
      icon: [
        { url: siteConfig.assets.favicon, type: "image/svg+xml" },
        { url: siteConfig.assets.icon32, sizes: "32x32", type: "image/png" },
        { url: siteConfig.assets.icon16, sizes: "16x16", type: "image/png" },
      ],
      shortcut: [{ url: siteConfig.assets.faviconIco }],
      apple: [
        {
          url: siteConfig.assets.appleTouchIcon,
          sizes: "180x180",
          type: "image/png",
        },
      ],
    },
    manifest: `/${locale}/manifest.webmanifest`,
    openGraph: {
      type: "website",
      locale: localeConfigs[locale].tag,
      url: siteConfig.url,
      title: siteConfig.name,
      description,
      siteName: siteConfig.name,
      images: [
        {
          url: `/${locale}/og`,
          width: 1200,
          height: 630,
          alt: t("meta.ogAlt"),
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title: siteConfig.name,
      description,
    },
    robots: {
      index: true,
      follow: true,
      googleBot: { index: true, follow: true },
    },
  };
}

export const viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#FAFBFC" },
    { media: "(prefers-color-scheme: dark)", color: "#090A0E" },
  ],
};

export function generateStaticParams() {
  return siteConfig.locales.map((locale) => ({ locale }));
}

export default async function LocaleLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const cfg = localeConfigs[locale as Locale] ?? localeConfigs.en;
  setRequestLocale(locale);
  const messages = await getMessages();

  // Reading `headers()` opts every route under this layout into dynamic
  // rendering, and that is the point, not a side effect: a nonce is unique
  // per request, so a prerendered page would serve inline flight scripts
  // stamped with a nonce that no longer matches the response header, and
  // hydration would be blocked outright. The CSP and static output for these
  // routes cannot both exist — see `src/lib/security/csp.ts`.
  const nonce = (await headers()).get(NONCE_HEADER) ?? undefined;

  return (
    <html
      lang={cfg.tag}
      dir={cfg.dir}
      className={fontVariables}
      suppressHydrationWarning
    >
      <body className="font-sans">
        <LocaleMessages
          locale={locale}
          messages={prepkitClientMessages(messages)}
        >
          <Providers nonce={nonce}>{children}</Providers>
        </LocaleMessages>
      </body>
    </html>
  );
}
