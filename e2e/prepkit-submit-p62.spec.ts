import { readFileSync } from "node:fs";

import type { Page } from "@playwright/test";
import { expect, test } from "./support/test";

import { trackUnload } from "./support/diagnostics";

/**
 * Prompt 62 Phase 3, P1-32: submit a resource.
 *
 * - an untouched form never says "We restored your draft." (the empty form
 *   used to be stored on mount, so the next visit claimed a restore)
 * - a real draft is restored after a reload with a "Discard draft" action
 *   that empties the form, forgets the draft and returns focus to the URL
 * - required fields carry a visible marker and `aria-required`, explained
 *   once; "Listing is free…" appears once
 * - categories match the directory registry (Data structures included) and
 *   the catch-all type reads "Other"
 * - sending an empty form shows the shared error summary and focuses the
 *   first invalid field; an http:// URL is refused inline
 *
 * Nothing is sent to the server: every check stops before "Send for
 * review" succeeds, so no database fixture is needed.
 */

type Catalog = Record<string, any>;

function catalog(): Catalog {
  return JSON.parse(readFileSync("messages/en.json", "utf8")).prepkit;
}

async function visit(page: Page, path: string) {
  await page.goto(path, { waitUntil: "networkidle" });
  // The draft and restore logic runs after hydration.
  await page.waitForFunction(() =>
    Boolean(document.querySelector("form[aria-busy]")),
  );
}

test.describe("@p62 submit a resource (P1-32)", () => {
  test("required marks, one free note, registry categories and Other type", async ({
    page,
  }) => {
    trackUnload(page);
    const t = catalog();
    const submit = t.growth.submit;
    await visit(page, "/en/submit");

    await expect(page.getByText(submit.draftRestored)).toHaveCount(0);
    await expect(page.getByText(submit.freeNote)).toHaveCount(1);
    await expect(page.locator("[data-required-note]")).toHaveCount(1);
    for (const label of [
      submit.urlLabel,
      submit.titleLabel,
      submit.typeLabel,
      submit.descriptionLabel,
      submit.publisherLabel,
      submit.emailLabel,
    ])
      await expect(page.getByLabel(label)).toHaveAttribute(
        "aria-required",
        "true",
      );
    await expect(page.getByLabel(submit.originalLabel)).toHaveAttribute(
      "aria-required",
      "true",
    );
    await expect(page.getByLabel(submit.difficultyLabel)).not.toHaveAttribute(
      "aria-required",
      "true",
    );

    await expect(
      page.getByRole("checkbox", {
        name: t.registries.categories.dataStructures.name,
      }),
    ).toBeVisible();
    const type = page.getByLabel(submit.typeLabel);
    await expect(
      type.locator("option", { hasText: submit.typeOther }),
    ).toHaveAttribute("value", "unknown");
    await expect(
      type.locator("option", {
        hasText: new RegExp(`^${t.registries.listingTypes.unknown}$`),
      }),
    ).toHaveCount(0);
  });

  test("an empty send lists every problem and focuses the first field", async ({
    page,
  }) => {
    trackUnload(page);
    const submit = catalog().growth.submit;
    await visit(page, "/en/submit");
    await page.getByRole("button", { name: submit.submit }).click();
    const summary = page.getByRole("alert").filter({
      hasText: submit.errorSummary,
    });
    await expect(summary).toBeVisible();
    const url = page.getByLabel(submit.urlLabel);
    await expect(url).toBeFocused();
    await expect(url).toHaveAttribute("aria-invalid", "true");

    await url.fill("http://example.com/plain-http");
    await page.getByRole("button", { name: submit.submit }).click();
    await expect(page.getByText(submit.invalidUrl)).toBeVisible();
    await expect(url).toBeFocused();
  });

  test("restores only a real draft and can discard it", async ({ page }) => {
    trackUnload(page);
    const submit = catalog().growth.submit;
    // A fresh visit stores nothing, so a reload restores nothing.
    await visit(page, "/en/submit");
    await page.reload({ waitUntil: "networkidle" });
    await expect(page.getByText(submit.draftRestored)).toHaveCount(0);

    await page.getByLabel(submit.titleLabel).fill("P62 draft title");
    await expect(page.getByText(submit.draftSaved)).toBeVisible();
    await visit(page, "/en/submit");
    await expect(page.getByText(submit.draftRestored)).toBeVisible();
    await expect(page.getByLabel(submit.titleLabel)).toHaveValue(
      "P62 draft title",
    );

    await page.getByRole("button", { name: submit.discardDraft }).click();
    await expect(page.getByText(submit.draftRestored)).toHaveCount(0);
    await expect(page.getByLabel(submit.titleLabel)).toHaveValue("");
    await expect(page.getByLabel(submit.urlLabel)).toBeFocused();
    await visit(page, "/en/submit");
    await expect(page.getByText(submit.draftRestored)).toHaveCount(0);
  });
});
