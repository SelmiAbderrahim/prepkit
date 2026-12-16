import { isLocale, locales } from "@/lib/i18n/config";

/**
 * Prompt 71 P7.2: the "Guide me" words (`prepkit.guide`) for one locale, as
 * a static JSON file per locale. The lazy guide host fetches it when a guide
 * or the picker first opens, so no page's client catalog carries them. Only
 * public catalog copy; nothing per member.
 */
export const dynamic = "force-static";
export const dynamicParams = false;

export function generateStaticParams() {
  return locales.map((locale) => ({ locale }));
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ locale: string }> },
) {
  const { locale } = await params;
  if (!isLocale(locale)) return new Response(null, { status: 404 });
  const catalog = (await import(`../../../../../../messages/${locale}.json`))
    .default as { prepkit?: { guide?: unknown } };
  return Response.json(
    { prepkit: { guide: catalog.prepkit?.guide ?? {} } },
    {
      headers: {
        "Cache-Control": "public, max-age=3600, stale-while-revalidate=86400",
      },
    },
  );
}
