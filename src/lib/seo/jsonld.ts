import { absoluteSiteUrl, siteConfig } from "./site";

const BASE = siteConfig.url;

/**
 * `Organization`. Defaults come from the site config; a PrepKit page
 * passes its own name, logo path and description. `sameAs` is emitted only
 * when the caller supplies profile URLs that exist, never guessed.
 */
export function organizationJsonLd(overrides?: {
  name?: string;
  /** Site-relative logo path, e.g. "/brand/prepkit/app-512.png". */
  logoPath?: `/${string}`;
  description?: string;
  sameAs?: readonly string[];
}) {
  const sameAs = overrides?.sameAs?.filter(Boolean) ?? [];
  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: overrides?.name ?? siteConfig.name,
    url: BASE,
    logo: absoluteSiteUrl(
      overrides?.logoPath ?? siteConfig.assets.organizationLogo,
    ),
    description: overrides?.description ?? siteConfig.description,
    ...(sameAs.length > 0 ? { sameAs } : {}),
  } as const;
}

/**
 * Prompt 71 P2.3: the operator `Organization` on the legal notice. Every
 * property is a configured operator fact; an unset fact is left out rather
 * than guessed. The address stays one unparsed string (`PostalAddress`
 * `streetAddress`) because the operator supplies it as one line.
 */
export function legalOrganizationJsonLd(facts: {
  legalName: string;
  address?: string | null;
  country?: string | null;
  email?: string | null;
  registration?: string | null;
}) {
  const address =
    facts.address || facts.country
      ? {
          address: {
            "@type": "PostalAddress",
            ...(facts.address ? { streetAddress: facts.address } : {}),
            ...(facts.country ? { addressCountry: facts.country } : {}),
          },
        }
      : {};
  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: siteConfig.name,
    legalName: facts.legalName,
    url: BASE,
    ...address,
    ...(facts.email ? { email: facts.email } : {}),
    ...(facts.registration ? { identifier: facts.registration } : {}),
  } as const;
}

/**
 * `WebSite`. A `SearchAction` is declared only when the caller passes the
 * absolute target of a real search route with the `{search_term_string}`
 * placeholder.
 */
export function websiteJsonLd(options?: {
  name?: string;
  description?: string;
  /** e.g. `${BASE}/en/search?q={search_term_string}` */
  searchTarget?: string;
}) {
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: options?.name ?? siteConfig.name,
    url: BASE,
    description: options?.description ?? siteConfig.description,
    ...(options?.searchTarget
      ? {
          potentialAction: {
            "@type": "SearchAction",
            target: {
              "@type": "EntryPoint",
              urlTemplate: options.searchTarget,
            },
            "query-input": "required name=search_term_string",
          },
        }
      : {}),
  } as const;
}

export function breadcrumbJsonLd(items: { name: string; url: string }[]) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: item.name,
      item: `${BASE}${item.url}`,
    })),
  } as const;
}

/**
 * A list of the pages a hub links to, in the order the hub renders them.
 *
 * Same contract as `breadcrumbJsonLd`: the caller passes locale-prefixed paths
 * and this prepends the host, nothing else. Items are built from the same
 * registry the hub maps over to render its visible link grid, so the schema
 * cannot drift from the copy a crawler can see.
 */
export function itemListJsonLd(items: { name: string; url: string }[]) {
  return {
    "@context": "https://schema.org",
    "@type": "ItemList",
    itemListElement: items.map((item, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: item.name,
      url: `${BASE}${item.url}`,
    })),
  } as const;
}

export function webPageJsonLd(page: {
  name: string;
  description: string;
  /** Locale-prefixed path of the page itself, e.g. "/en/legal/terms". */
  path: string;
}) {
  return {
    "@context": "https://schema.org",
    "@type": "WebPage",
    name: page.name,
    description: page.description,
    url: `${BASE}${page.path}`,
    isPartOf: { "@type": "WebSite", name: siteConfig.name, url: BASE },
  } as const;
}

export function faqJsonLd(faqs: { question: string; answer: string }[]) {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faqs.map((f) => ({
      "@type": "Question",
      name: f.question,
      acceptedAnswer: { "@type": "Answer", text: f.answer },
    })),
  } as const;
}

export function softwareApplicationJsonLd(app: {
  name: string;
  description: string;
  applicationCategory?: string;
  /** Locale-prefixed path of the page. Defaults to the site root. */
  path?: string;
}) {
  return {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: app.name,
    description: app.description,
    applicationCategory: app.applicationCategory ?? "WebApplication",
    operatingSystem: "Any",
    url: app.path ? `${BASE}${app.path}` : BASE,
    offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
  } as const;
}

/** External resources are listed by their actual destination, without claiming
 * that PrepKit owns or relicenses the linked work. */
export function resourceListJsonLd(items: { name: string; url: string }[]) {
  return {
    "@context": "https://schema.org",
    "@type": "ItemList",
    itemListElement: items.map((item, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: item.name,
      url: item.url,
    })),
  } as const;
}

export function courseJsonLd(course: {
  name: string;
  description?: string;
  url: string;
}) {
  return {
    "@context": "https://schema.org",
    "@type": "Course",
    ...course,
  } as const;
}

/** Type-specific listing metadata without invented offers, reviews or authors. */
export function resourceJsonLd(resource: {
  type: string;
  name: string;
  /** Omitted when PrepKit shows no summary (prompt 64 P1-4). */
  description?: string;
  url: string;
}) {
  const type =
    resource.type === "book"
      ? "Book"
      : resource.type === "tool"
        ? "SoftwareApplication"
        : "CreativeWork";
  return {
    "@context": "https://schema.org",
    "@type": type,
    name: resource.name,
    ...(resource.description ? { description: resource.description } : {}),
    url: resource.url,
  } as const;
}

export function guideJsonLd(guide: {
  title: string;
  description: string;
  path: string;
  dateModified: string;
}) {
  return {
    "@context": "https://schema.org",
    "@type": "Article",
    headline: guide.title,
    description: guide.description,
    url: `${BASE}${guide.path}`,
    dateModified: guide.dateModified,
    author: { "@type": "Organization", name: siteConfig.name },
  } as const;
}

/**
 * `LearningResource` for a PrepKit-written practice question (content-depth
 * program, 2026-12-09). `path` is the locale-prefixed page path; the host is
 * prepended here, as in `breadcrumbJsonLd`. The author and publisher are
 * PrepKit; no company, rating, review or outcome is ever declared.
 */
export function learningResourceJsonLd(resource: {
  name: string;
  description: string;
  /** Locale-prefixed path of the page itself, e.g. "/en/questions/practice/x". */
  path: string;
  /** BCP 47 tag of the page copy. */
  inLanguage: string;
  /** Localized kind, e.g. "Coding". */
  learningResourceType: string;
  /** Localized difficulty, labeled by the caller as PrepKit's estimate. */
  educationalLevel: string;
  /** Localized topic names the question teaches. */
  teaches: readonly string[];
  dateModified: string;
}) {
  return {
    "@context": "https://schema.org",
    "@type": "LearningResource",
    name: resource.name,
    description: resource.description,
    url: `${BASE}${resource.path}`,
    inLanguage: resource.inLanguage,
    learningResourceType: resource.learningResourceType,
    educationalLevel: resource.educationalLevel,
    educationalUse: "practice",
    teaches: [...resource.teaches],
    isAccessibleForFree: true,
    dateModified: resource.dateModified,
    author: { "@type": "Organization", name: siteConfig.name, url: BASE },
    publisher: { "@type": "Organization", name: siteConfig.name, url: BASE },
  } as const;
}
