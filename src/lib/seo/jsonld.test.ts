/**
 * Regression locks on the JSON-LD builders. Each contract here was once broken
 * by a harmless-looking edit, and the damage only shows up weeks later in
 * Search Console, so the contracts are pinned rather than commented.
 */

import { describe, expect, it } from "vitest";

import {
  breadcrumbJsonLd,
  courseJsonLd,
  faqJsonLd,
  itemListJsonLd,
  organizationJsonLd,
  resourceListJsonLd,
  softwareApplicationJsonLd,
  webPageJsonLd,
  websiteJsonLd,
} from "./jsonld";
import { siteConfig } from "./site";

const BASE = siteConfig.url;

describe("breadcrumbJsonLd", () => {
  const items = [
    { name: "Home", url: "/es" },
    { name: "State requirements", url: "/es/states" },
    { name: "California", url: "/es/states/ca" },
  ];

  it("emits absolute URLs that keep the caller's locale prefix verbatim", () => {
    // The builder must NOT normalise, strip or re-add a locale: callers pass
    // `prefixLocale(...)` output, and any rewriting here silently points
    // every non-English breadcrumb at the English page.
    const ld = breadcrumbJsonLd(items) as {
      itemListElement: { item: string; position: number; name: string }[];
    };
    expect(ld.itemListElement.map((i) => i.item)).toEqual([
      `${BASE}/es`,
      `${BASE}/es/states`,
      `${BASE}/es/states/ca`,
    ]);
  });

  it("numbers positions from 1 in caller order", () => {
    const ld = breadcrumbJsonLd(items) as {
      itemListElement: { position: number; name: string }[];
    };
    expect(ld.itemListElement.map((i) => i.position)).toEqual([1, 2, 3]);
    expect(ld.itemListElement.map((i) => i.name)).toEqual([
      "Home",
      "State requirements",
      "California",
    ]);
  });

  it("is a BreadcrumbList with the schema.org context", () => {
    const ld = breadcrumbJsonLd(items);
    expect(ld["@type"]).toBe("BreadcrumbList");
    expect(ld["@context"]).toBe("https://schema.org");
  });
});

describe("websiteJsonLd", () => {
  it("declares no potentialAction", () => {
    // There is no /search route. A sitelinks SearchAction pointing at one is
    // a broken-schema signal, not a free rich result.
    const ld = websiteJsonLd() as Record<string, unknown>;
    expect(ld.potentialAction).toBeUndefined();
    expect(JSON.stringify(ld)).not.toContain("SearchAction");
    expect(JSON.stringify(ld)).not.toContain("search");
  });

  it("is a WebSite rooted at the canonical host", () => {
    expect(websiteJsonLd()["@type"]).toBe("WebSite");
    expect(websiteJsonLd().url).toBe(BASE);
  });
});

describe("organizationJsonLd", () => {
  it("uses an absolute logo URL on the canonical host", () => {
    const ld = organizationJsonLd();
    expect(ld.url).toBe(BASE);
    expect(ld.logo).toBe(`${BASE}${siteConfig.assets.organizationLogo}`);
    expect(ld.logo.startsWith("http")).toBe(true);
  });
});

describe("softwareApplicationJsonLd", () => {
  const app = {
    name: "PrepKit",
    description: "Interview prep",
  };

  it("falls back to the site root when no path is given", () => {
    expect(softwareApplicationJsonLd(app).url).toBe(BASE);
  });

  it("keeps the caller's locale-prefixed path", () => {
    expect(softwareApplicationJsonLd({ ...app, path: "/ja/about" }).url).toBe(
      `${BASE}/ja/about`,
    );
  });

  it("defaults applicationCategory to WebApplication", () => {
    expect(softwareApplicationJsonLd(app).applicationCategory).toBe(
      "WebApplication",
    );
    expect(
      softwareApplicationJsonLd({
        ...app,
        applicationCategory: "EducationalApplication",
      }).applicationCategory,
    ).toBe("EducationalApplication");
  });
});

describe("itemListJsonLd", () => {
  const items = [
    { name: "California", url: "/en/states/ca" },
    { name: "New York", url: "/en/states/ny" },
  ];

  it("numbers positions from 1 in caller order", () => {
    const ld = itemListJsonLd(items);
    expect(ld["@type"]).toBe("ItemList");
    expect(ld.itemListElement.map((i) => i.position)).toEqual([1, 2]);
    expect(ld.itemListElement.map((i) => i.name)).toEqual([
      "California",
      "New York",
    ]);
  });

  it("keeps the caller's locale prefix verbatim", () => {
    // Same contract as breadcrumbJsonLd: the builder never guesses a locale.
    const ld = itemListJsonLd([{ name: "x", url: "/ar/vs/formpros" }]);
    expect(ld.itemListElement[0]?.url).toBe(`${BASE}/ar/vs/formpros`);
  });

  it("emits an empty list rather than inventing entries", () => {
    expect(itemListJsonLd([]).itemListElement).toEqual([]);
  });
});

describe("webPageJsonLd", () => {
  const page = {
    name: "Terms of service",
    description: "d",
    path: "/en/legal/terms",
  };

  it("points at the caller's locale-prefixed path", () => {
    const ld = webPageJsonLd(page);
    expect(ld["@type"]).toBe("WebPage");
    expect(ld.url).toBe(`${BASE}/en/legal/terms`);
  });

  it("declares the page as part of the site", () => {
    expect(webPageJsonLd(page).isPartOf).toEqual({
      "@type": "WebSite",
      name: siteConfig.name,
      url: BASE,
    });
  });
});

describe("faqJsonLd", () => {
  it("maps every FAQ to a Question with an acceptedAnswer", () => {
    const ld = faqJsonLd([{ question: "Is this legal?", answer: "Yes, for…" }]);
    expect(ld["@type"]).toBe("FAQPage");
    expect(ld.mainEntity).toEqual([
      {
        "@type": "Question",
        name: "Is this legal?",
        acceptedAnswer: { "@type": "Answer", text: "Yes, for…" },
      },
    ]);
  });
});

describe("directory JSON-LD", () => {
  it("maps external resources without rewriting ownership or destinations", () => {
    expect(
      resourceListJsonLd([
        { name: "Synthetic book", url: "https://example.invalid/book" },
        { name: "Synthetic course", url: "https://example.invalid/course" },
      ]),
    ).toEqual({
      "@context": "https://schema.org",
      "@type": "ItemList",
      itemListElement: [
        {
          "@type": "ListItem",
          position: 1,
          name: "Synthetic book",
          url: "https://example.invalid/book",
        },
        {
          "@type": "ListItem",
          position: 2,
          name: "Synthetic course",
          url: "https://example.invalid/course",
        },
      ],
    });
  });

  it("emits Course with and without an optional description", () => {
    expect(
      courseJsonLd({
        name: "Synthetic course",
        description: "Original fixture description",
        url: "https://example.invalid/course",
      }),
    ).toEqual({
      "@context": "https://schema.org",
      "@type": "Course",
      name: "Synthetic course",
      description: "Original fixture description",
      url: "https://example.invalid/course",
    });
    expect(
      courseJsonLd({
        name: "Link-only course",
        url: "https://example.invalid/link-only",
      }),
    ).not.toHaveProperty("description");
  });
});

describe("every builder emits URLs on the canonical host only", () => {
  it("no hardcoded domain leaks into any payload", () => {
    const payloads = [
      organizationJsonLd(),
      websiteJsonLd(),
      breadcrumbJsonLd([{ name: "Home", url: "/en" }]),
      softwareApplicationJsonLd({
        name: "n",
        description: "d",
        path: "/en/about",
      }),
      itemListJsonLd([{ name: "California", url: "/en/states/ca" }]),
      webPageJsonLd({ name: "n", description: "d", path: "/en/legal/terms" }),
    ];
    for (const payload of payloads) {
      for (const url of JSON.stringify(payload).match(/https?:\/\/[^"]+/g) ??
        []) {
        // `https://schema.org/...` is vocabulary, not a link: `@context` and
        // enum values like `Offer.availability` are defined to be schema.org
        // URIs. Everything else must be on our own host.
        expect(
          url.startsWith(BASE) || url.startsWith("https://schema.org"),
          `off-host URL: ${url}`,
        ).toBe(true);
      }
    }
  });
});
