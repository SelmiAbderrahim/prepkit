import { LegalLinks } from "@/components/prepkit/legal/links";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { GrowthBoundary } from "@/components/prepkit/growth/growth-boundary";
import { SubmitForm } from "@/components/prepkit/growth/submit-form";
import { JsonLd } from "@/components/seo/json-ld";
import { parseLocale, prefixLocale } from "@/lib/i18n/config";
import { prepkitMetadata } from "@/lib/prepkit/metadata";
import {
  CATEGORY_REGISTRY,
  DIFFICULTY_LEVEL_IDS,
  LISTING_TYPE_IDS,
} from "@/lib/prepkit/registries";
import {
  PREPKIT_PATHS,
  authFlowHref,
  registryMessageKey,
} from "@/lib/prepkit/shell";
import { breadcrumbJsonLd } from "@/lib/seo/jsonld";
import { getShellViewer } from "@/server/prepkit/shell-viewer";

type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const locale = parseLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({
    locale,
    namespace: "prepkit.growth.submit",
  });
  return prepkitMetadata({
    locale,
    path: "/submit",
    title: t("metaTitle"),
    description: t("metaDescription"),
    visibility: "public",
  });
}

/**
 * Public submit-your-resource page (prompt 41). The explanation is server
 * rendered; the form is the only client leaf. Registry labels are resolved
 * here so the browser gets short option lists instead of the catalogs.
 */
export default async function SubmitPage({ params }: Props) {
  const locale = parseLocale((await params).locale);
  setRequestLocale(locale);
  const [t, tr, viewer] = await Promise.all([
    getTranslations({ locale, namespace: "prepkit.growth.submit" }),
    getTranslations({ locale, namespace: "prepkit.registries" }),
    getShellViewer(),
  ]);
  const path = prefixLocale("/submit", locale);
  const options = {
    // P1-32: a submitter picks "Other", not "Unknown". The stored value
    // stays `unknown`, the only catch-all the submission schema accepts.
    types: LISTING_TYPE_IDS.map((id) => ({
      id,
      label: id === "unknown" ? t("typeOther") : tr(`listingTypes.${id}`),
    })),
    // P1-32: every directory category, sub-categories such as "Data
    // structures" included, in registry order. The header menu shows only
    // top-level ones (`categoryNav`), which hid sub-categories here.
    categories: [...CATEGORY_REGISTRY]
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((category) => ({
        id: category.id,
        label: tr(registryMessageKey(category.nameKey)),
      })),
    difficulties: DIFFICULTY_LEVEL_IDS.map((id) => ({
      id,
      label: tr(`difficultyLevels.${id}`),
    })),
  };
  return (
    <main
      id="main-content"
      tabIndex={-1}
      className="mx-auto w-full max-w-pk-prose space-y-8 px-4 py-8 outline-none sm:px-6"
    >
      <JsonLd
        data={breadcrumbJsonLd([
          { name: "PrepKit", url: prefixLocale("/", locale) },
          { name: t("title"), url: prefixLocale("/submit", locale) },
        ])}
      />
      <header className="space-y-3">
        <h1 className="text-2xl font-semibold tracking-tight">{t("title")}</h1>
        <p className="text-lg text-pk-ink-muted">{t("intro")}</p>
        {/* P1-32: "Listing is free…" is said once, here; the form does not
            repeat it above the send button. */}
        <p className="text-sm text-pk-ink">{t("freeNote")}</p>
      </header>
      {
        await LegalLinks({
          locale,
          slugs: ["submissions", "acceptable-use"],
          notice: "submission",
        })
      }
      {/* The shared form pieces (character counter) read prepkit.ui.form. */}
      <GrowthBoundary locale={locale} namespaces={["submit"]} ui={["form"]}>
        <SubmitForm
          locale={locale}
          signedIn={viewer.status === "member"}
          signInHref={authFlowHref(locale, PREPKIT_PATHS.signIn, path)}
          options={options}
        />
      </GrowthBoundary>
    </main>
  );
}
