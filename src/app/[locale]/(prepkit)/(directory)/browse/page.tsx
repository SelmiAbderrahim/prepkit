import {
  DirectorySearch,
  FeaturedCategories,
  LatestApprovedListings,
} from "@/components/prepkit/directory-discovery";
import { newsletterSignupProps } from "@/components/prepkit/growth/newsletter-section";
import { NewsletterSignup } from "@/components/prepkit/growth/newsletter-signup";
import { JsonLd } from "@/components/seo/json-ld";
import { parseLocale, prefixLocale } from "@/lib/i18n/config";
import { directoryPath } from "@/lib/prepkit/directory-pages";
import { prepkitMetadata } from "@/lib/prepkit/metadata";
import { breadcrumbJsonLd } from "@/lib/seo/jsonld";
import { directoryIndex } from "@/server/prepkit/directory-pages";
import { getTranslations, setRequestLocale } from "next-intl/server";
import Link from "next/link";

type Props = { params: Promise<{ locale: string }> };
export async function generateMetadata({ params }: Props) {
  const locale = parseLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "prepkit.search" });
  return prepkitMetadata({
    locale,
    path: "/browse",
    title: t("metaTitle"),
    description: t("metaDescription"),
    visibility: "public",
  });
}
export default async function Browse({ params }: Props) {
  const locale = parseLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "prepkit" });
  const [pages, newsletter] = await Promise.all([
    directoryIndex(),
    newsletterSignupProps({ locale, surface: "home" }),
  ]);
  return (
    <main
      id="main-content"
      tabIndex={-1}
      className="mx-auto w-full max-w-pk-content space-y-8 px-4 py-8 outline-none sm:px-6"
    >
      <JsonLd
        data={breadcrumbJsonLd([
          { name: "PrepKit", url: prefixLocale("/", locale) },
          { name: t("directory.browse"), url: prefixLocale("/browse", locale) },
        ])}
      />
      <header className="space-y-4">
        <h1 className="text-2xl font-semibold">{t("directory.browse")}</h1>
        <p>{t("search.intro")}</p>
        <DirectorySearch locale={locale} />
      </header>
      {pages.length > 0 ? (
        <nav aria-label={t("directory.related")}>
          <ul>
            {pages.map((page) => (
              <li key={`${page.family}:${page.slug}`}>
                <Link
                  prefetch={false}
                  className="inline-flex min-h-11 min-w-11 items-center underline"
                  href={`/${locale}${directoryPath(page.family, page.slug)}`}
                >
                  {page.editorial.copies[locale]?.title}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      ) : null}
      <FeaturedCategories locale={locale} />
      <LatestApprovedListings locale={locale} />
      <NewsletterSignup {...newsletter} />
    </main>
  );
}
