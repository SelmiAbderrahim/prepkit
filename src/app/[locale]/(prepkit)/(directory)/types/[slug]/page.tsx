import { parseLocale } from "@/lib/i18n/config";
import { prepkitMetadata } from "@/lib/prepkit/metadata";
import { LISTING_TYPE_REGISTRY } from "@/lib/prepkit/registries";
import { registryMessageKey } from "@/lib/prepkit/shell";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import SearchPage from "../../search/page";
type Props = {
  params: Promise<{ locale: string; slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};
export function generateStaticParams() {
  return LISTING_TYPE_REGISTRY.map((row) => ({ slug: row.slug }));
}
export async function generateMetadata({ params }: Props) {
  const { locale: raw, slug } = await params;
  const locale = parseLocale(raw);
  setRequestLocale(locale);
  const entry = LISTING_TYPE_REGISTRY.find((row) => row.slug === slug);
  if (!entry) notFound();
  const t = await getTranslations({ locale, namespace: "prepkit" });
  return prepkitMetadata({
    locale,
    path: `/types/${slug}`,
    title: t(`registries.${registryMessageKey(entry.nameKey)}`),
    description: t("search.metaDescription"),
    visibility: "utility",
  });
}
export default async function Page({ params, searchParams }: Props) {
  const values = await params;
  const entry = LISTING_TYPE_REGISTRY.find((row) => row.slug === values.slug);
  if (!entry) notFound();
  return SearchPage({
    params: Promise.resolve(values),
    searchParams: Promise.resolve({ ...(await searchParams), type: entry.id }),
  });
}
