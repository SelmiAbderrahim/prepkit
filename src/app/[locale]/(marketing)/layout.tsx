import { RouteProgress } from "@/components/prepkit/route-progress";
import { PublicFooter } from "@/components/prepkit/shell/public-footer";
import { PublicHeader } from "@/components/prepkit/shell/public-header";
import { SkipToContent } from "@/components/prepkit/shell/skip-to-content";
import type { Locale } from "@/lib/i18n/config";
import { getTranslations, setRequestLocale } from "next-intl/server";
import type { ReactNode } from "react";

/** Shell for the legal pages, which render the same HTML for every visitor. */
export default async function LegalLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "prepkit.shell" });
  return (
    <div className="pk-root flex min-h-screen flex-col">
      <SkipToContent label={t("skipToContent")} />
      <RouteProgress label={t("boundary.loading")} />
      <PublicHeader locale={locale as Locale} />
      <div className="flex-1">{children}</div>
      <PublicFooter locale={locale as Locale} />
    </div>
  );
}
