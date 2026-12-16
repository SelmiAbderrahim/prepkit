import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
vi.mock("next-intl/server", () => ({
  getTranslations:
    async ({ namespace }: { namespace: string }) =>
    (key: string) =>
      `${namespace}.${key}`,
}));
import { AttributionFooter } from "./attribution-footer";
const source = {
  license: "mit",
  sourceRepo: "owner/repository",
  sourceUrl: "https://example.com/source",
  party: "Original author",
  sourceCommit: "a".repeat(40),
  lastSynced: "2026-10-01T00:00:00Z",
  modificationNote: "Edited headings",
  notice: "Copyright original author. Permission is hereby granted.",
};
it("keeps attribution visible while provenance and the complete license notice remain in a closed disclosure", async () => {
  const { container } = render(
    await AttributionFooter({ locale: "en", source, collapsible: true }),
  );
  const details = container.querySelector("details")!;
  expect(details).not.toHaveAttribute("open");
  expect(screen.getByText("Original author")).toBeVisible();
  expect(container.querySelector("footer > div time")).toHaveAttribute(
    "dateTime",
    source.lastSynced.replace("Z", ".000Z"),
  );
  // P3.4: seven characters shown; the full immutable hash stays reachable.
  expect(details.textContent).toContain(source.sourceCommit.slice(0, 7));
  expect(
    details.querySelector(`[title="${source.sourceCommit}"]`),
  ).not.toBeNull();
  expect(details.textContent).toContain(source.modificationNote);
  expect(details.textContent).toContain(source.notice);
  expect(
    details.querySelector('a[href="https://github.com/owner/repository"]'),
  ).not.toBeNull();
});
it("preserves the detailed default attribution", async () => {
  const { container } = render(
    await AttributionFooter({ locale: "ar", source }),
  );
  expect(screen.getByText("Edited headings")).toBeVisible();
  expect(container.querySelector("time")).toHaveClass("whitespace-nowrap");
  expect(screen.getByRole("link", { name: /visitOriginal/ })).toHaveAttribute(
    "href",
    source.sourceUrl,
  );
});

it("keeps the compact credit on one truncated line with a complete localized tooltip", async () => {
  const { container } = render(
    await AttributionFooter({
      locale: "de",
      source: { ...source, party: "A very long original author name" },
      collapsible: true,
    }),
  );
  const credit = screen.getByTitle(
    /MIT License.*A very long original author name.*01\.10\.2026/,
  );
  expect(credit).toHaveClass("truncate", "min-w-0");
  expect(credit.parentElement).not.toHaveClass("flex-wrap");
  expect(credit.parentElement?.querySelector("time")).toHaveClass(
    "whitespace-nowrap",
    "shrink-0",
  );
  expect(container.querySelector("details time")).toHaveAttribute(
    "dateTime",
    source.lastSynced.replace("Z", ".000Z"),
  );
  expect(container.querySelector("summary svg")).not.toBeNull();
});

it("renders only the card disclosure with license and author inside (prompt 61 P3.2)", async () => {
  const { container } = render(
    await AttributionFooter({ locale: "en", source, disclosureOnly: true }),
  );
  expect(container.querySelector("footer")).toBeNull();
  const details = container.querySelector("details[data-pk-provenance]")!;
  expect(details).not.toHaveAttribute("open");
  expect(details.querySelector("summary")).toHaveTextContent(
    /sourceAndLicense/,
  );
  expect(details.textContent).toContain("Original author");
  expect(details.textContent).toContain(source.notice);
  expect(
    details.querySelectorAll('a[rel="license noopener noreferrer"]'),
  ).toHaveLength(1);
});

it("shows the sentence of a combined source note that fits the record (prompt 64 P1-4)", async () => {
  const { INGESTION_SOURCES } = await import("@/lib/prepkit/ingestion");
  const { container } = render(
    await AttributionFooter({
      locale: "en",
      source: {
        ...source,
        modificationNote:
          INGESTION_SOURCES["system-design-primer"].modificationNote,
        record: { kind: "listing", type: "tool" },
      },
    }),
  );
  expect(container).toHaveTextContent("PrepKit lists this Anki deck by name");
  expect(container).not.toHaveTextContent("exercise titles");
});
