import { parseLocale } from "@/lib/i18n/config";
import { renderOgImage } from "@/lib/seo/og";
import { getTranslations, setRequestLocale } from "next-intl/server";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ locale: string }> },
) {
  const { locale } = await params;
  setRequestLocale(parseLocale(locale));
  const t = await getTranslations({
    locale: parseLocale(locale),
    namespace: "prepkit.search",
  });
  const title = t("metaTitle");
  return renderOgImage(parseLocale(locale), { eyebrow: "PrepKit", title });
}
