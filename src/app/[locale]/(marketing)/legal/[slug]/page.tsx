import { LegalPage, legalMetadata } from "@/components/prepkit/legal/page";
import { isLegalSlug, legalSlugs } from "@/lib/prepkit/legal";
import { notFound } from "next/navigation";
type Props = {
  params: Promise<{ locale: string; slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};
export function generateStaticParams() {
  return legalSlugs
    .filter((slug) => !["terms", "privacy", "acceptable-use"].includes(slug))
    .map((slug) => ({ slug }));
}
export async function generateMetadata({ params }: Props) {
  const { locale, slug } = await params;
  if (!isLegalSlug(slug)) notFound();
  return legalMetadata(locale, slug);
}
export default async function Page({ params, searchParams }: Props) {
  const { locale, slug } = await params;
  if (!isLegalSlug(slug)) notFound();
  return LegalPage({
    locale,
    slug,
    query: slug === "takedown" ? await searchParams : {},
  });
}
