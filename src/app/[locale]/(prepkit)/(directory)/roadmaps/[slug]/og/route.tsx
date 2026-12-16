import { parseLocale } from "@/lib/i18n/config";
import { renderOgImage } from "@/lib/seo/og";
import {
  readDirectoryPage,
  readRoadmapFallback,
} from "@/server/prepkit/directory-pages";
import { notFound } from "next/navigation";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ locale: string; slug: string }> },
) {
  const { locale, slug } = await params;
  const page = await readDirectoryPage("role", slug);
  // Prompt 61: a roadmap served on its own URL keeps its source title.
  const title = page
    ? page.editorial.copies[parseLocale(locale)]?.title
    : (await readRoadmapFallback(slug))?.title;
  if (!title) notFound();
  return renderOgImage(parseLocale(locale), {
    eyebrow: "PrepKit",
    title,
  });
}
