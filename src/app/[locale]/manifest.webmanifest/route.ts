import { isLocale } from "@/lib/i18n/config";
import { prepkitWebManifest } from "@/lib/prepkit/web-manifest";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ locale: string }> },
) {
  const { locale } = await params;
  if (!isLocale(locale)) return new Response(null, { status: 404 });
  return Response.json(prepkitWebManifest(locale), {
    headers: { "Cache-Control": "public, max-age=3600" },
  });
}
