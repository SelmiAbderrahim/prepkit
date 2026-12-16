import { Breadcrumb } from "@/components/prepkit/breadcrumb";
import { JsonLd } from "@/components/seo/json-ld";
import { parseLocale, prefixLocale } from "@/lib/i18n/config";
import { prepkitMetadata } from "@/lib/prepkit/metadata";
import { sitemapLabels } from "@/lib/prepkit/sitemap-labels";
import { itemListJsonLd } from "@/lib/seo/jsonld";
import { seoEntries } from "@/server/prepkit/seo-discovery";
import { getTranslations, setRequestLocale } from "next-intl/server";

type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props) {
  const locale = parseLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "prepkit.seo" });
  return prepkitMetadata({
    locale,
    path: "/sitemap",
    title: t("title"),
    description: t("description"),
    visibility: "public",
  });
}

export default async function Page({ params }: Props) {
  const locale = parseLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "prepkit" });
  const entries = (await seoEntries()).filter(
    (entry) => entry.path !== "/sitemap",
  );
  const hubs = await getTranslations({
    locale,
    namespace: "prepkit.directory.hubs",
  });
  const labels = sitemapLabels({
    home: t("seo.homeLink"),
    best: hubs("best.title"),
    roadmaps: hubs("role.title"),
    questions: t("shell.nav.questions"),
    questionPractice: t("shell.nav.questionPractice"),
    topics: hubs("topic.title"),
    companies: hubs("company.title"),
    companyPolicies: t("shell.nav.companyPolicies"),
    languages: hubs("language.title"),
    browse: t("directory.browse"),
    faq: t("shell.footer.faq"),
    submit: t("shell.footer.submit"),
    newsletter: t("shell.footer.newsletter"),
    legal: t("legal.ui.title"),
  });
  const links = entries.flatMap((entry) => {
    // P2-24: every link carries a readable, localized name; a path never
    // stands in for one. An unlabelled static page is left out rather than
    // shown as "/path" (the label test keeps the list complete).
    const name =
      entry.titles?.[locale] ??
      entry.titles?.en ??
      (entry.path.startsWith("/legal/")
        ? t(`legal.pages.${entry.path.slice(7)}.title`)
        : labels[entry.path]);
    return name
      ? [{ ...entry, name, url: prefixLocale(entry.path, locale) }]
      : [];
  });
  const crumbs = [
    { name: "PrepKit", url: prefixLocale("/", locale) },
    { name: t("seo.title"), url: prefixLocale("/sitemap", locale) },
  ];
  return (
    <main
      id="main-content"
      tabIndex={-1}
      className="mx-auto w-full max-w-pk-content space-y-6 px-4 py-10 outline-none sm:px-6"
    >
      <JsonLd data={itemListJsonLd(links)} />
      <Breadcrumb label={t("ui.breadcrumb.label")} items={crumbs} jsonLd />
      <h1 className="text-2xl font-semibold">{t("seo.title")}</h1>
      <p>{t("seo.description")}</p>
      <a
        href={`/${locale}/feed.xml`}
        className="inline-flex min-h-11 min-w-11 items-center underline"
      >
        {t("seo.feedTitle")}
      </a>
      <ul className="grid gap-x-8 sm:grid-cols-2">
        {links.map((link) => (
          <li key={link.path}>
            <a
              href={link.url}
              lang={link.family === "listings" ? "en" : undefined}
              dir="auto"
              className="inline-flex min-h-11 min-w-11 items-center py-2 underline"
            >
              {link.name}
            </a>
          </li>
        ))}
      </ul>
    </main>
  );
}
