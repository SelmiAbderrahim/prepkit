import {
  DIRECTORY_FAMILIES,
  directoryHubPath,
  directoryPath,
} from "@/lib/prepkit/directory-pages";
import {
  LEGAL_EFFECTIVE_DATE,
  legalPath,
  legalSlugs,
} from "@/lib/prepkit/legal";
import {
  ORIGINAL_QUESTION_INDEX_PATH,
  originalQuestionPath,
} from "@/lib/prepkit/original-question-index";
import {
  LICENSE_REGISTRY,
  SOURCE_REPOSITORY_REGISTRY,
} from "@/lib/prepkit/registries";
import { siteConfig } from "@/lib/seo/site";
import { directoryIndex } from "@/server/prepkit/directory-pages";
import { readOriginalQuestionDiscovery } from "@/server/prepkit/original-questions";
import { getTranslations } from "next-intl/server";

// The map must reflect withdrawals immediately, including writes from a CLI.
// Page data retains its explicit revision-keyed cache in directoryIndex.
export const revalidate = 0;
const label = (value: string) => value.replace(/[\[\]\\\r\n]/g, " ");
export async function GET() {
  const [pages, t, directory, legal, hubs] = await Promise.all([
    directoryIndex(),
    getTranslations({ locale: "en", namespace: "prepkit.seo.llms" }),
    getTranslations({ locale: "en", namespace: "prepkit.directory" }),
    getTranslations({ locale: "en", namespace: "prepkit.legal.pages" }),
    getTranslations({ locale: "en", namespace: "prepkit.directory.hubs" }),
  ]);
  // Content-depth program (2026-12-09): approved PrepKit original practice
  // questions, with the PrepKit-written label, while any are published.
  const originals = await readOriginalQuestionDiscovery();
  const oq = await getTranslations({
    locale: "en",
    namespace: "prepkit.originalQuestions",
  });
  const practice = originals.length
    ? [
        "",
        `## ${label(oq("directory.heading"))}`,
        "",
        label(oq("label")),
        "",
        `- [${label(oq("index.heading"))}](${siteConfig.url}/en${ORIGINAL_QUESTION_INDEX_PATH}): ${label(oq("index.metaDescription"))}`,
        ...originals.map(
          (question) =>
            `- [${label(question.titles.en ?? question.slug)}](${siteConfig.url}/en${originalQuestionPath(question.slug)})`,
        ),
      ]
    : [];
  const lines = [
    "# PrepKit",
    "",
    `> ${t("tagline")}`,
    "",
    t("policy"),
    "",
    `## ${t("directory")}`,
    "",
    `- [${directory("browse")}](${siteConfig.url}/en/browse)`,
    // 3x prompt 14: hubs that list at least one approved page. No counts.
    ...DIRECTORY_FAMILIES.filter((family) =>
      pages.some((page) => page.family === family),
    ).map(
      (family) =>
        `- [${label(hubs(`${family}.title`))}](${siteConfig.url}/en${directoryHubPath(family)}): ${label(hubs(`${family}.description`))}`,
    ),
    ...pages.map(
      (page) =>
        `- [${label(page.editorial.copies.en?.title ?? page.slug)}](${siteConfig.url}/en${directoryPath(page.family, page.slug)}): ${label(page.editorial.copies.en?.description ?? "")}`,
    ),
    ...practice,
    "",
    `## ${t("sources")}`,
    "",
    ...SOURCE_REPOSITORY_REGISTRY.map((source) => {
      const license = LICENSE_REGISTRY.find(
        (value) => value.id === source.licenseId,
      );
      return `- [${label(source.ownerName)}](${source.repositoryUrl}): ${t(
        "sourceLine",
        {
          classification: source.classification,
          version: source.lastVerifiedLicenseCommit,
          license: license?.licenseUrl ?? t("noReuseGrant"),
        },
      )}`;
    }),
    "",
    `## ${t("policies")}`,
    "",
    ...legalSlugs.map(
      (slug) =>
        `- [${label(legal(`${slug}.title`))}](${siteConfig.url}/en${legalPath(slug)}): ${t("effective", { date: LEGAL_EFFECTIVE_DATE })}`,
    ),
    "",
    `## ${t("optional")}`,
    "",
    `- [${t("sitemap")}](${siteConfig.url}/directory-sitemap.xml): ${t("sitemapDescription")}`,
    "",
  ];
  return new Response(lines.join("\n"), {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
}
