import { describe, expect, it } from "vitest";

import { siteConfig } from "@/lib/seo/site";
import { concealedMetadata, prepkitMetadata } from "./metadata";

describe("PrepKit localized metadata", () => {
  it.each([
    ["public", true, true],
    ["utility", false, true],
    ["private", false, false],
  ] as const)("renders %s visibility", (visibility, index, follow) => {
    const metadata = prepkitMetadata({
      locale: "ar",
      path: "/search",
      title: "عنوان",
      description: "وصف",
      visibility,
      noReferrer: visibility === "private",
    });
    expect(metadata.title).toEqual({ absolute: "عنوان · PrepKit" });
    expect(metadata.description).toBe("وصف");
    expect(metadata.alternates?.canonical).toBe(
      visibility === "utility" ? "/ar/browse" : "/ar/search",
    );
    expect(metadata.robots).toMatchObject({ index, follow });
    expect(metadata.referrer).toBe(
      visibility === "private" ? "no-referrer" : undefined,
    );
    if (visibility === "private")
      expect(metadata.alternates?.languages).toBeUndefined();
    else expect(metadata.alternates?.languages).toHaveProperty("en");
  });

  it("conceals private route identity", () => {
    expect(concealedMetadata("Not found")).toEqual({
      title: { absolute: "Not found · PrepKit" },
      robots: {
        index: false,
        follow: false,
        googleBot: { index: false, follow: false },
      },
    });
  });

  it("builds the landing self canonical, all eight hreflangs plus x-default, and localized card", () => {
    const metadata = prepkitMetadata({
      locale: "ar",
      path: "/",
      title: "دليل التحضير للمقابلات البرمجية",
      description: "دليل مفتوح المصدر لموارد وأسئلة المقابلات البرمجية.",
      visibility: "public",
      ogPath: "/og",
      ogAlt: "بطاقة PrepKit",
    });
    expect(metadata.alternates?.canonical).toBe("/ar");
    expect(Object.keys(metadata.alternates?.languages ?? {})).toHaveLength(9);
    expect(metadata.alternates?.languages).toMatchObject({
      en: "/en",
      ar: "/ar",
      "x-default": "/en",
    });
    expect(metadata.openGraph).toMatchObject({
      title: "دليل التحضير للمقابلات البرمجية",
      description: "دليل مفتوح المصدر لموارد وأسئلة المقابلات البرمجية.",
      images: [
        expect.objectContaining({
          url: expect.stringMatching(/\/ar\/og$/),
          alt: "بطاقة PrepKit",
        }),
      ],
    });
    expect(metadata.twitter).toMatchObject({
      card: "summary_large_image",
      images: [expect.stringMatching(/\/ar\/og$/)],
    });
  });

  it.each(["/search", "/categories/algorithms", "/types/course"])(
    "canonicalizes the non-indexable facet utility %s to browse with noindex,follow",
    (path) => {
      const metadata = prepkitMetadata({
        locale: "en",
        path,
        title: "Qualified interview resources",
        description:
          "Browse curated software-engineering interview resources with clear source, format, topic, and licensing details for focused preparation.",
        visibility: "utility",
      });
      expect(metadata.alternates?.canonical).toBe("/en/browse");
      expect(metadata.robots).toMatchObject({ index: false, follow: true });
      expect(metadata.openGraph).toMatchObject({
        url: `${siteConfig.url}/en/browse`,
      });
    },
  );

  it("keeps valid boundary-length descriptions and distinct localized titles intact", () => {
    const titles = ["Backend interview roadmap", "Array interview questions"];
    const descriptions = ["x".repeat(120), "y".repeat(160)];
    const metadata = titles.map((title, index) =>
      prepkitMetadata({
        locale: "en",
        path: `/topics/${index}`,
        title,
        description: descriptions[index] as string,
        visibility: "public",
      }),
    );
    const absoluteTitle = (value: (typeof metadata)[number]) =>
      value.title &&
      typeof value.title === "object" &&
      "absolute" in value.title
        ? value.title.absolute
        : value.title;
    expect(new Set(metadata.map(absoluteTitle)).size).toBe(2);
    expect(new Set(metadata.map((value) => value.description)).size).toBe(2);
    expect(metadata.map((value) => String(value.description).length)).toEqual([
      120, 160,
    ]);
    expect(
      metadata.every((value) => String(absoluteTitle(value)).length <= 60),
    ).toBe(true);
  });
});
