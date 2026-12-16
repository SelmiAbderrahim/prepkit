import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

vi.mock("next-intl/server", () => ({
  getTranslations:
    async ({ namespace }: { namespace: string }) =>
    (key: string) =>
      `${namespace}.${key}`,
}));

import { licenseNoticeId } from "@/lib/prepkit/license-notices";
import { AttributionFooter } from "./attribution-footer";
import { PageLicenses } from "./page-licenses";

const notice = (holder: string) =>
  `MIT License\n\nCopyright (c) ${holder}\n\nPermission is hereby granted, free of charge.`;

it("prints each license text once, collapsed, with every copyright line (prompt 64 P1-5)", async () => {
  const { container } = render(
    (await PageLicenses({
      locale: "en",
      sources: [
        { notice: notice("A"), license: "mit", party: "A" },
        { notice: notice("B"), license: "mit", party: "B" },
        { notice: notice("A"), license: "mit", party: "A" },
      ],
    }))!,
  );
  expect(
    screen.getByRole("heading", {
      name: "prepkit.attribution.pageLicenses.heading",
    }),
  ).toBeInTheDocument();
  const all = container.querySelectorAll("details");
  expect(all).toHaveLength(1);
  const details = all[0] as HTMLDetailsElement;
  expect(details).not.toHaveAttribute("open");
  expect(details.id).toBe(licenseNoticeId(notice("B")));
  expect(container.textContent?.match(/Permission is hereby/g)).toHaveLength(1);
  expect(container).toHaveTextContent("Copyright (c) A");
  expect(container).toHaveTextContent("Copyright (c) B");
  expect(details.querySelector("summary")).toHaveTextContent("A, B");
});

it("renders nothing when the page has no license text", async () => {
  expect(
    await PageLicenses({ locale: "en", sources: [{ notice: null }] }),
  ).toBeNull();
});

it("links a card's notice to the page section instead of printing it", async () => {
  const { container } = render(
    await AttributionFooter({
      locale: "en",
      noticeOnPage: true,
      source: {
        license: "mit",
        sourceRepo: "owner/repository",
        sourceUrl: "https://example.com/source",
        party: "A",
        notice: notice("A"),
      },
    }),
  );
  expect(container).not.toHaveTextContent("Permission is hereby granted");
  expect(container.querySelector("[data-license-text-link]")).toHaveAttribute(
    "href",
    `#${licenseNoticeId(notice("A"))}`,
  );
});
