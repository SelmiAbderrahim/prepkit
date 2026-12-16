import { describe, expect, it } from "vitest";

import { listingPublisher } from "./listing-facts";

const base = {
  publisher: null,
  url: "https://www.techinterviewhandbook.org/algorithms/array/",
  sourceRepo: "tech-interview-handbook",
  attribution: { party: "Yangshun Tay" },
};

describe("listingPublisher (prompt 62 P1-28)", () => {
  it("uses the source author when the source is the listed work", () => {
    expect(listingPublisher(base)).toBe("Yangshun Tay");
    expect(
      listingPublisher({
        ...base,
        url: "https://github.com/yangshun/tech-interview-handbook/blob/x/a.md",
      }),
    ).toBe("Yangshun Tay");
  });

  it("prefers a recorded publisher", () => {
    expect(listingPublisher({ ...base, publisher: " Press " })).toBe("Press");
  });

  it.each([
    ["a collection curator", { sourceRepo: "free-programming-books" }],
    ["an awesome list", { sourceRepo: "awesome-go" }],
    ["a link-only source", { sourceRepo: "developer-roadmap" }],
    ["an unregistered source", { sourceRepo: "owner/unknown" }],
    ["no source", { sourceRepo: null }],
    ["an empty party", { attribution: { party: " " } }],
    [
      "a link into another repository",
      { url: "https://github.com/someone/else" },
    ],
  ])("never invents one for %s", (_label, patch) => {
    expect(listingPublisher({ ...base, ...patch })).toBeNull();
  });
});
