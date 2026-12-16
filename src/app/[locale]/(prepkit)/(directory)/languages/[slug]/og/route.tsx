import { parseLocale } from "@/lib/i18n/config";
import { renderOgImage } from "@/lib/seo/og";
import { readDirectoryPage } from "@/server/prepkit/directory-pages";
import { notFound } from "next/navigation";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ locale: string; slug: string }> },
) {
  const { locale, slug } = await params;
  const page = await readDirectoryPage("language", slug);
  const copy = page?.editorial.copies[parseLocale(locale)];
  if (!copy) notFound();
  return renderOgImage(parseLocale(locale), {
    eyebrow: "PrepKit",
    title: copy.title,
  });
}
