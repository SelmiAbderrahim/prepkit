import { render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  listingMetadata: vi.fn(() => ({ title: "listing" })),
  listingPage: vi.fn(() => <main>listing</main>),
  questionMetadata: vi.fn(() => ({ title: "question" })),
  questionPage: vi.fn(() => <main>question</main>),
}));

vi.mock("@/components/prepkit/detail/listing-detail", () => ({
  listingDetailMetadata: mocks.listingMetadata,
  ListingDetailPage: mocks.listingPage,
}));
vi.mock("@/components/prepkit/detail/question-detail", () => ({
  questionDetailMetadata: mocks.questionMetadata,
  QuestionDetailPage: mocks.questionPage,
}));

import ListingPage, {
  generateMetadata as listingMetadata,
  revalidate as listingRevalidate,
} from "./[locale]/(prepkit)/(directory)/listings/[slug]/page";
import QuestionPage, {
  generateMetadata as questionMetadata,
  revalidate as questionRevalidate,
} from "./[locale]/(prepkit)/(directory)/questions/[slug]/page";

const props = {
  params: Promise.resolve({ locale: "en", slug: "fixture" }),
};

describe("detail route wrappers", () => {
  it("delegates listing metadata and rendering with one-minute freshness", () => {
    expect(listingRevalidate).toBe(60);
    expect(listingMetadata(props)).toEqual({ title: "listing" });
    render(ListingPage(props));
    expect(mocks.listingMetadata).toHaveBeenCalledWith(props);
    expect(mocks.listingPage).toHaveBeenCalledWith(props, undefined);
  });

  it("delegates question metadata and rendering with one-minute freshness", () => {
    expect(questionRevalidate).toBe(60);
    expect(questionMetadata(props)).toEqual({ title: "question" });
    render(QuestionPage(props));
    expect(mocks.questionMetadata).toHaveBeenCalledWith(props);
    expect(mocks.questionPage).toHaveBeenCalledWith(props, undefined);
  });
});
