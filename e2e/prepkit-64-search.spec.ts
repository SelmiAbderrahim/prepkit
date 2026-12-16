import en from "../messages/en.json" with { type: "json" };
import { expect, test } from "./support/test";

/**
 * Prompt 64 P1-8: `/search` as a visitor. A filter narrows and is
 * reflected in the URL (`topic=`, the one subject parameter), sorting
 * applies on change and shows the chosen order, Previous/Next carry
 * `rel=prev/next`, and an empty result offers suggestions and "Clear
 * filters". Every checkbox has a name, a facet count reads once, and every
 * listing card has Details and Save.
 */
const m = en.prepkit;

test("filter, sort, paginate and recover from an empty result", async ({
  page,
}) => {
  test.setTimeout(600_000);
  await page.goto("/en/search", { timeout: 300_000 });
  await page.waitForLoadState("networkidle");

  // Every checkbox is named, and its count is text once.
  const names = await page
    .locator('input[type="checkbox"]')
    .evaluateAll((boxes) =>
      boxes.map((box) =>
        [...((box as HTMLInputElement).labels ?? [])]
          .map((label) => label.textContent ?? "")
          .join(""),
      ),
    );
  expect(names.length).toBeGreaterThan(5);
  for (const name of names) {
    expect(name.trim()).not.toBe("");
    const figures = name.match(/\d[\d,]*/g) ?? [];
    expect(new Set(figures).size, name).toBe(figures.length);
  }
  await expect(page.locator('input[name="category"]')).toHaveCount(0);

  // Every listing card has Details and Save.
  const cards = page.locator("[data-pk-listing-card]");
  const count = await cards.count();
  expect(count).toBeGreaterThan(0);
  for (let index = 0; index < count; index += 1) {
    const card = cards.nth(index);
    await expect(
      card.getByRole("link", {
        name: new RegExp(`^${m.ui.listing.detailsShort}`),
      }),
    ).toHaveCount(1);
    await expect(
      card.getByRole("button", {
        name: new RegExp(
          `^(${m.detail.actions.favorite.save}|${m.detail.actions.favorite.saved})`,
        ),
      }),
    ).toHaveCount(1);
  }

  // Filter: one topic, applied on change.
  await page
    .locator('input[type="checkbox"][name="type"][value="book"]')
    .check();
  await page.waitForURL(/type=book/, { timeout: 120_000 });
  await page.waitForLoadState("networkidle");
  await expect(
    page.locator('input[type="checkbox"][name="type"][value="book"]'),
  ).toBeChecked();

  // Sort: applies on change and shows the chosen order.
  await page.locator("#pk-search-sort").selectOption("newest");
  await page.waitForURL(/sort=newest/, { timeout: 120_000 });
  await page.waitForLoadState("networkidle");
  await expect(page.locator("#pk-search-sort")).toHaveValue("newest");
  expect(page.url()).toContain("type=book");

  // Pagination: Next then Previous, with rel.
  const next = page.locator('a[rel~="next"]');
  await expect(next).toHaveCount(1);
  await next.click();
  await page.waitForURL(/page=2/, { timeout: 120_000 });
  const previous = page.locator('a[rel~="prev"]');
  await expect(previous).toHaveText(m.search.previousPage);
  await previous.click();
  // Page 1 may drop the `page` parameter.
  await page.waitForURL(
    (url) => (url.searchParams.get("page") ?? "1") === "1",
    { timeout: 120_000 },
  );
  await expect(page.locator("#pk-search-sort")).toHaveValue("newest");

  // Empty state: suggestions and Clear filters.
  await page.goto("/en/search?q=zzqqxxv&type=book", { timeout: 300_000 });
  await expect(
    page.getByRole("list", { name: m.search.popularLabel }).getByRole("link"),
  ).not.toHaveCount(0);
  // The empty state and the active-filter bar both offer it.
  const clears = page.getByRole("link", { name: m.ui.filters.clear });
  const hrefs = await clears.evaluateAll((links) =>
    links.map((link) => link.getAttribute("href")),
  );
  expect(hrefs.length).toBeGreaterThan(0);
  expect(new Set(hrefs).size).toBe(1);
  const clear = clears.last();
  await expect(clear).toBeVisible();
  await clear.click();
  await page.waitForURL((url) => !url.search.includes("type="), {
    timeout: 120_000,
  });
});

test("the retired category= name moves to topic= permanently", async ({
  request,
}) => {
  const response = await request.get("/en/search?q=graph&category=algorithms", {
    maxRedirects: 0,
  });
  expect(response.status()).toBe(301);
  expect(response.headers().location).toMatch(
    /\/en\/search\?q=graph&topic=algorithms$/,
  );
});
