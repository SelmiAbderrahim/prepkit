/**
 * Prompt 62 P2-24: the HTML site map names every static page in the
 * viewer's language. These are the static paths discovery can list
 * (`src/server/prepkit/seo-discovery.ts`); detail pages bring their own
 * titles and legal pages use their policy titles.
 */
export const SITEMAP_STATIC_PATHS = [
  "",
  "/best",
  "/roadmaps",
  "/questions",
  "/questions/practice",
  "/topics",
  "/companies",
  "/companies/ai-policies",
  "/languages",
  "/browse",
  "/faq",
  "/submit",
  "/newsletter",
  "/legal",
] as const;

export type SitemapStaticPath = (typeof SITEMAP_STATIC_PATHS)[number];

/** Localized names for every static page the discovery list can include. */
export function sitemapLabels(names: {
  home: string;
  best: string;
  roadmaps: string;
  questions: string;
  questionPractice: string;
  topics: string;
  companies: string;
  companyPolicies: string;
  languages: string;
  browse: string;
  faq: string;
  submit: string;
  newsletter: string;
  legal: string;
}): Record<SitemapStaticPath, string> & Record<string, string | undefined> {
  return {
    "": names.home,
    "/best": names.best,
    "/roadmaps": names.roadmaps,
    "/questions": names.questions,
    "/questions/practice": names.questionPractice,
    "/topics": names.topics,
    "/companies": names.companies,
    "/companies/ai-policies": names.companyPolicies,
    "/languages": names.languages,
    "/browse": names.browse,
    "/faq": names.faq,
    "/submit": names.submit,
    "/newsletter": names.newsletter,
    "/legal": names.legal,
  };
}
