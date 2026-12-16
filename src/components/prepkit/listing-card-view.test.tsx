import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("./detail/lazy-favorite-toggle", () => ({
  LazyFavoriteToggle: ({ targetId }: { targetId: string }) => (
    <button type="button">Save {targetId}</button>
  ),
}));

import {
  type ListingCardData,
  cardLicenses,
  listingCardLabels,
  listingCardModel,
} from "./listing-card";
import { ListingCardList } from "./listing-card-list";

const t = (key: string, values?: Record<string, string | number>) =>
  values ? `${key}:${JSON.stringify(values)}` : key;

const listing: ListingCardData = {
  id: "11111111-2222-4333-8444-555555555555",
  slug: "fixture-book",
  title: "Fixture book",
  description: "A free book about graphs and trees for interview practice.",
  url: "https://books.example/fixture",
  type: "book",
  difficulty: "unknown",
  priceModel: "free",
  sponsored: false,
  disclosure: null,
  tags: [],
  attribution: {
    license: "cc-by-4.0",
    sourceRepo: "free-programming-books",
    sourceUrl: "https://github.com/EbookFoundation/free-programming-books",
    party: "Fixture contributors",
  },
};

describe("result card models (prompt 70 P1-1 budget)", () => {
  it("omits default fields and names the license by id", () => {
    const model = listingCardModel(t, "en", listing, {
      titleId: "pk-r1",
      detailHref: "/en/listings/fixture-book",
      showBookmark: true,
      noticeOnPage: true,
    });
    expect(model).not.toHaveProperty("key");
    expect(model).not.toHaveProperty("rel");
    expect(model).not.toHaveProperty("headingLevel");
    expect(model).not.toHaveProperty("requiredNotice");
    expect(model).not.toHaveProperty("topics");
    expect(model.summary).toEqual({ text: listing.description });
    expect(model.credit).toEqual({ kind: "license", id: "cc-by-4.0" });
    expect(model.provenance).toBe(true);
    // The model is data, a few hundred bytes, not an element tree.
    expect(JSON.stringify(model).length).toBeLessThan(700);
  });

  it("sends each license name once per list", () => {
    const licenses = cardLicenses(["cc-by-4.0", "cc-by-4.0", null]);
    expect(Object.keys(licenses)).toEqual(["cc-by-4.0"]);
    expect(licenses["cc-by-4.0"]?.short).toBeTruthy();
  });

  it("renders the same card markup on the client, with one new-tab note", () => {
    const models = [0, 1].map((index) =>
      listingCardModel(
        t,
        "en",
        { ...listing, slug: `fixture-${index}`, sponsored: index === 1 },
        {
          titleId: `pk-r${index + 1}`,
          detailHref: `/en/listings/fixture-${index}`,
          showBookmark: true,
          noticeOnPage: true,
        },
      ),
    );
    const { container } = render(
      <ListingCardList
        locale="en"
        models={models}
        labels={{
          ...listingCardLabels(t, "en", ["cc-by-4.0"]),
          opensOriginalId: "pk-opens-original",
        }}
      />,
    );
    expect(container.querySelectorAll("[data-pk-listing-card]")).toHaveLength(
      2,
    );
    expect(container.querySelectorAll("#pk-opens-original")).toHaveLength(1);
    const title = screen.getAllByRole("link", { name: "Fixture book" })[0];
    expect(title).toHaveAttribute("aria-describedby", "pk-opens-original");
    expect(title).toHaveAttribute("rel", "noopener noreferrer");
    expect(
      screen.getAllByRole("link", { name: "Fixture book" })[1],
    ).toHaveAttribute("rel", "sponsored noopener noreferrer");
    expect(
      container.querySelector('a[rel="license noopener noreferrer"]'),
    ).toHaveTextContent(
      listingCardLabels(t, "en", ["cc-by-4.0"]).licenses["cc-by-4.0"]
        ?.short as string,
    );
    expect(
      screen.getAllByRole("note", {
        name: "attribution.sourceLanguageEnglish",
      }),
    ).toBeTruthy();
    expect(
      container.querySelector("[data-pk-provenance-link]"),
    ).toHaveAttribute("href", "/en/listings/fixture-0#source");
    expect(
      screen.getAllByRole("button", { name: `Save ${listing.id}` }),
    ).toHaveLength(2);
  });
});
