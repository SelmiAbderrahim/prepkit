import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("./detail/lazy-favorite-toggle", () => ({
  LazyFavoriteToggle: ({ targetId }: { targetId: string }) => (
    <button type="button">Bookmark {targetId}</button>
  ),
}));

vi.mock("next-intl/server", () => ({
  getTranslations:
    async ({ namespace }: { namespace: string }) =>
    (key: string) =>
      `${namespace}.${key}`,
}));
vi.mock("./attribution-footer", () => ({
  AttributionFooter: ({ source }: { source: { party: string } }) => (
    <footer>Credit: {source.party}</footer>
  ),
}));
vi.mock("./notices", () => ({
  LicenseNotice: ({ work }: { work: string }) => (
    <aside>shareAlike: {work}</aside>
  ),
  SourceLanguageNotice: () => <p>Source content: English</p>,
}));

import { ListingCard, type ListingCardData } from "./listing-card";

const base: ListingCardData = {
  slug: "fixture",
  title: "Fixture resource",
  description: "Synthetic description",
  url: "https://resource.example/item",
  type: "course",
  difficulty: "easy",
  priceModel: "free",
  sponsored: true,
  disclosure: "Paid placement",
  tags: [
    "algorithms",
    "system-design",
    "behavioral",
    "javascript",
    "python",
    "databases",
    "extra",
  ],
  attribution: {
    license: null,
    sourceRepo: null,
    sourceUrl: "https://source.example/original",
    party: "Fixture author",
  },
};

describe("ListingCard", () => {
  it("renders safe sponsored links, disclosure, tags, attribution, and heading", async () => {
    render(
      await ListingCard({
        locale: "en",
        listing: base,
        headingLevel: 2,
        className: "custom",
      }),
    );
    const link = screen.getByRole("link", { name: /Fixture resource/ });
    expect(link).toHaveAttribute("rel", "sponsored noopener noreferrer");
    expect(link).toHaveAttribute("href", "https://resource.example/item");
    expect(
      screen.getByRole("heading", { level: 2 }).closest("article"),
    ).toHaveClass("custom");
    expect(screen.getByText("Paid placement")).toBeVisible();
    // Compact card (prompt 61 P3.2): three topic chips, and an original
    // listing names its author on the credit line without a disclosure.
    expect(screen.getByRole("list", { name: /topics/ }).children).toHaveLength(
      3,
    );
    expect(document.querySelector("[data-pk-card-credit]")).toHaveTextContent(
      /originalDescription/,
    );
    expect(document.querySelector("footer")).toBeNull();
  });

  it("shows known level and price badges and hides unknown ones (P1-23)", async () => {
    const { unmount } = render(
      await ListingCard({ locale: "en", listing: base }),
    );
    expect(
      screen.getByText("prepkit.registries.difficultyLevels.easy"),
    ).toBeVisible();
    expect(screen.getByText("prepkit.ui.listing.price.free")).toBeVisible();
    unmount();
    render(
      await ListingCard({
        locale: "ar",
        listing: { ...base, difficulty: "unknown", priceModel: "unknown" },
      }),
    );
    expect(screen.queryByText(/difficultyLevels/)).toBeNull();
    expect(screen.queryByText(/ui\.listing\.price/)).toBeNull();
    expect(
      screen.getByText("prepkit.registries.listingTypes.course"),
    ).toBeVisible();
  });

  it("labels a featured listing", async () => {
    render(
      await ListingCard({
        locale: "en",
        listing: { ...base, featured: true },
      }),
    );
    expect(screen.getByText(/directory.featured/)).toBeVisible();
  });

  it.each(["javascript:bad", "not a URL"])(
    "renders unsafe URL %s as text",
    async (url) => {
      render(
        await ListingCard({
          locale: "ar",
          listing: {
            ...base,
            url,
            sponsored: false,
            disclosure: null,
            tags: [],
            priceModel: "other",
          },
        }),
      );
      expect(
        screen.queryByRole("link", { name: /Fixture resource/ }),
      ).toBeNull();
      expect(screen.getByText("Fixture resource")).toBeVisible();
      expect(screen.queryByText(/price\./)).toBeNull();
      expect(screen.queryByRole("list", { name: /topics/ })).toBeNull();
      expect(screen.queryByText("Paid placement")).toBeNull();
    },
  );

  it("renders a safe unsponsored external link without a sponsored relation", async () => {
    render(
      await ListingCard({
        locale: "en",
        listing: { ...base, sponsored: false, disclosure: null },
        headingLevel: 3,
      }),
    );
    expect(
      screen.getByRole("heading", { level: 3 }).querySelector("a"),
    ).toHaveAttribute("rel", "noopener noreferrer");
  });

  it.each([
    ["roadmap.sh URL", { ...base, url: "https://roadmap.sh/backend" }],
    [
      "link-only source registry",
      {
        ...base,
        url: "https://example.test/resource",
        attribution: {
          ...base.attribution,
          sourceRepo: "developer-roadmap",
        },
      },
    ],
  ])("never renders body content for a %s", async (_name, listing) => {
    render(await ListingCard({ locale: "en", listing }));
    expect(screen.queryByText(base.description)).toBeNull();
  });

  it("renders share-alike notice and suppresses an empty sponsored disclosure", async () => {
    render(
      await ListingCard({
        locale: "en",
        listing: {
          ...base,
          disclosure: null,
          attribution: { ...base.attribution, license: "cc-by-sa-4.0" },
        },
      }),
    );
    expect(screen.getByText(/shareAlike/)).toBeVisible();
    expect(screen.queryByText(/disclosure/)).toBeNull();
  });

  it("adds an opt-in internal detail link without replacing the original title link", async () => {
    render(
      await ListingCard({
        locale: "en",
        listing: base,
        detailHref: "/en/listings/fixture",
      }),
    );
    expect(
      screen.getByRole("link", { name: /listing.details/ }),
    ).toHaveAttribute("href", "/en/listings/fixture");
    expect(
      screen
        .getAllByRole("link", { name: /Fixture resource/ })
        .find((link) => link.getAttribute("href") === base.url),
    ).toBeDefined();
  });
});

it("never shows a generic summary sentence (prompt 64 P1-4)", async () => {
  const generic =
    "A reading reference for preparing technical explanations. Topics: Caching.";
  const { container } = render(
    await ListingCard({
      locale: "es",
      listing: {
        ...base,
        description: generic,
        editorialSummaries: {
          es: "Referencia de lectura para preparar explicaciones técnicas. Temas: caché.",
        },
      },
    }),
  );
  expect(container.querySelector("[data-pk-card-summary]")).toBeNull();
  expect(container).not.toHaveTextContent("Referencia de lectura");
  expect(container).not.toHaveTextContent("A reading reference");
});

it("clamps the summary to two lines and uses the real listing id for saving", async () => {
  render(
    await ListingCard({
      locale: "en",
      listing: { ...base, id: "real-listing-id" },
      showBookmark: true,
    }),
  );
  // Prompt 70 P1-1: `.pk-card-summary` is the two-line clamp class.
  expect(document.querySelector("[data-pk-card-summary]")).toHaveClass(
    "pk-card-summary",
  );
  expect(
    screen.getByRole("button", { name: /Bookmark real-listing-id/ }),
  ).toBeVisible();
});

it("keeps the domain, linked license and author visible and the provenance in a disclosure", async () => {
  render(
    await ListingCard({
      locale: "ar",
      listing: {
        ...base,
        sponsored: false,
        disclosure: null,
        attribution: {
          ...base.attribution,
          license: "mit",
          sourceRepo: "tech-interview-handbook",
        },
      },
    }),
  );
  const credit = document.querySelector("[data-pk-card-credit]");
  expect(credit).toHaveTextContent("resource.example");
  expect(credit?.querySelector("bdi")).toHaveAttribute("dir", "ltr");
  expect(
    credit?.querySelector('a[rel="license noopener noreferrer"]'),
  ).toHaveTextContent("MIT");
  expect(credit).toHaveTextContent("Fixture author");
  // The source-language notice is a compact "EN" note with the full text.
  expect(
    screen.getByRole("note", { name: /sourceLanguageEnglish/ }),
  ).toHaveTextContent("EN");
  // No third-party favicon request: the domain icon is a local SVG.
  expect(document.querySelector("img")).toBeNull();
  expect(screen.getByText("Credit: Fixture author")).toBeInTheDocument();
});
