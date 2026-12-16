import { readFileSync } from "node:fs";

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next-intl", () => ({
  useTranslations: (namespace: string) => (key: string) =>
    `${namespace}.${key}`,
}));
vi.mock("next-intl/server", () => ({
  getTranslations:
    async ({ namespace }: { namespace: string }) =>
    (key: string, values?: Record<string, unknown>) =>
      `${namespace}.${key}${values ? ` ${JSON.stringify(values)}` : ""}`,
}));
vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...props
  }: React.AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

import { AttributionFooter } from "./attribution-footer";
import { PkButton, pkButtonVariants } from "./button";
import { ConfirmDialog } from "./confirm-dialog";
import { FacetFilterRail, facetValueLabel } from "./facet-filter-rail";
import { AiPolicyNotice, LicenseNotice, SourceLanguageNotice } from "./notices";
import { ProgressChecklist } from "./progress-checklist";
import { SearchBar } from "./search-bar";
import { LoadingRegion, Skeleton } from "./skeleton";
import { type StateKind, StatePanel } from "./state-panel";
import { PkTag, PkTagWithIcon, pkTagVariants } from "./tag";

const original = {
  license: null,
  sourceRepo: null,
  sourceUrl: "https://source.example/original",
  party: "Fixture author",
};

describe("PrepKit primitive rendering", () => {
  beforeEach(() => vi.restoreAllMocks());

  it("renders every button and tag variant with touch and reduced-motion classes", () => {
    for (const variant of [
      "primary",
      "secondary",
      "ghost",
      "danger",
      "link",
    ] as const) {
      // Prompt 70 P1-1: short design-system classes; the rules are CSS.
      expect(pkButtonVariants({ variant }).split(" ")).toEqual(
        expect.arrayContaining(["pk-btn", `pk-btn-${variant}`, "pk-btn-md"]),
      );
    }
    const css = readFileSync("src/styles/globals.css", "utf8");
    const rule = (selector: string) =>
      new RegExp(`\\${selector}\\s*\\{\\s*@apply ([^;]+);`).exec(css)?.[1] ??
      "";
    for (const token of [
      "min-h-11",
      "min-w-11",
      "motion-reduce:transition-none",
      "rounded-pk",
    ])
      expect(rule(".pk-btn").split(" ")).toContain(token);
    expect(pkButtonVariants({}).split(" ")).toContain("pk-disabled");
    expect(css).toMatch(
      /\.pk-disabled:disabled:not\(\[aria-busy="true"\]\),\s*\.pk-disabled\[aria-disabled="true"\]:not\(\[aria-busy="true"\]\)\s*\{\s*(?:\/\*[^*]*\*\/\s*)?@apply cursor-not-allowed border-pk-line-strong bg-pk-sunken text-pk-ink-muted/,
    );
    expect(pkButtonVariants({ size: "lg", width: "full" })).toContain("w-full");
    expect(pkButtonVariants({ size: "icon" })).toContain("pk-btn-icon");
    expect(rule(".pk-btn-icon").split(" ")).toContain("w-11");
    render(<PkButton className="extra">Act</PkButton>);
    expect(screen.getByRole("button", { name: "Act" })).toHaveClass("extra");
    render(
      <PkButton asChild>
        <a href="/next">Continue</a>
      </PkButton>,
    );
    expect(screen.getByRole("link", { name: "Continue" })).toHaveAttribute(
      "href",
      "/next",
    );

    for (const tone of [
      "neutral",
      "accent",
      "success",
      "warning",
      "danger",
      "info",
    ] as const) {
      expect(pkTagVariants({ tone }).split(" ")).toEqual([
        "pk-tag",
        `pk-tag-${tone}`,
      ]);
      expect(readFileSync("src/styles/globals.css", "utf8")).toContain(
        `.pk-tag-${tone} {`,
      );
    }
    render(<PkTag tone="success">Visible meaning</PkTag>);
    render(
      <PkTagWithIcon tone="danger" icon={<span>decorative</span>}>
        Failed
      </PkTagWithIcon>,
    );
    expect(screen.getByText("Visible meaning")).toBeVisible();
    expect(screen.getByText("decorative").parentElement).toHaveAttribute(
      "aria-hidden",
      "true",
    );
  });

  it("renders search as a no-JS GET form with logical spacing and kept filters", async () => {
    render(
      await SearchBar({
        locale: "ar",
        id: "fixture-search",
        defaultValue: "graphs",
        keep: { category: "algorithms", role: "" },
        size: "lg",
        label: "Refine resources",
        className: "custom",
      }),
    );
    const form = screen.getByRole("search", { name: "Refine resources" });
    expect(form).toHaveAttribute("action", "/ar/search");
    expect(form).toHaveAttribute("method", "get");
    expect(form).toHaveClass("custom");
    expect(
      screen.getByRole("searchbox", { name: "Refine resources" }),
    ).toHaveClass("ps-9", "min-h-12");
    expect(screen.getByDisplayValue("graphs")).toHaveAttribute(
      "maxlength",
      "160",
    );
    expect(form.querySelector('input[name="category"]')).toHaveValue(
      "algorithms",
    );
    expect(form.querySelector('input[name="role"]')).toBeNull();
    expect(
      screen.getByRole("button", { name: /prepkit.ui.search.submit/ }),
    ).toHaveClass("min-h-12");
  });

  it("renders default compact search and every facet label branch", async () => {
    render(await SearchBar({ locale: "en", id: "default-search" }));
    expect(screen.getByRole("search")).toHaveAttribute(
      "aria-label",
      "prepkit.ui.search.label",
    );
    expect(screen.getByRole("searchbox")).toHaveClass("min-h-11");
    const t = (key: string) => `translated:${key}`;
    expect(facetValueLabel(t, "category", "unknown-category")).toBe(
      "unknown-category",
    );
    expect(facetValueLabel(t, "price", "free")).toContain("price.free");
    expect(facetValueLabel(t, "price", "unknown-price")).toBe("unknown-price");
    // Prompt 64 P1-8: one subject parameter; a category id under `topic`
    // keeps its category label, a topic id its topic label.
    expect(facetValueLabel(t, "topic", "algorithms")).toContain(
      "registries.categories",
    );
    expect(facetValueLabel(t, "topic", "trees")).toContain("topics.trees");
    expect(facetValueLabel(t, "featured" as never, "yes")).toBe("yes");
  });

  it("renders checked facet boxes in a classed form and ignores unknown facets", async () => {
    const { unmount } = render(
      await FacetFilterRail({
        locale: "ar",
        current: { q: "graph", topic: "algorithms", price: "free" },
        className: "rail",
        idPrefix: "rail",
        total: 5,
        facets: [
          { facet: "topic", value: "algorithms", count: 2 },
          { facet: "topic", value: "system-design", count: 5 },
          { facet: "topic", value: "behavioral", count: 5 },
          // Prompt 64 P1-8: category rows never form their own group.
          { facet: "category", value: "data-structures", count: 4 },
          { facet: "price", value: "free", count: 3 },
          { facet: "invalid", value: "ignored", count: 99 },
        ],
      }),
    );
    const form = screen.getByRole("form", { name: /filters.title/ });
    expect(form).toHaveClass("rail");
    const checked = screen
      .getAllByRole("checkbox")
      .filter((box) => (box as HTMLInputElement).checked)
      .map((box) => box.getAttribute("value"));
    expect(checked.sort()).toEqual(["algorithms", "free"]);
    expect(screen.getAllByText(/countLabel/)).toHaveLength(4);
    expect(screen.queryByDisplayValue("ignored")).toBeNull();
    expect(document.querySelector('input[name="category"]')).toBeNull();
    unmount();
    render(
      await FacetFilterRail({
        locale: "en",
        current: {},
        idPrefix: "rail",
        total: 3,
        facets: [{ facet: "price", value: "paid", count: 1 }],
      }),
    );
    expect(screen.getByRole("checkbox")).not.toBeChecked();
  });

  it("renders original and licensed attribution with safe external links", async () => {
    const { rerender } = render(
      await AttributionFooter({ locale: "en", source: original }),
    );
    expect(screen.getByText(/Fixture author/)).toBeVisible();
    expect(screen.queryByRole("link")).toBeNull();

    rerender(
      await AttributionFooter({
        locale: "en",
        source: {
          license: "mit",
          sourceRepo: "owner/repo",
          sourceUrl: "javascript:alert(1)",
          party: "Fixture author",
          sourceCommit: "abcdef1234567890",
          lastSynced: "2026-09-26T00:00:00.000Z",
          modificationNote: "Adapted structure",
        },
      }),
    );
    expect(screen.getByRole("link", { name: "MIT License" })).toHaveAttribute(
      "rel",
      expect.stringContaining("license"),
    );
    expect(screen.getByRole("link", { name: "owner/repo" })).toHaveAttribute(
      "href",
      "https://github.com/owner/repo",
    );
    // P3.4: seven characters shown, the full hash in title and name.
    const hash = screen.getByText("abcdef1");
    expect(hash).toBeVisible();
    expect(hash).toHaveAttribute("title", "abcdef1234567890");
    expect(hash).toHaveAttribute("aria-label", "abcdef1234567890");
    expect(screen.getByText("Adapted structure")).toBeVisible();
    expect(screen.queryByText(/visitOriginal/)).toBeNull();

    rerender(
      await AttributionFooter({
        locale: "ar",
        compact: true,
        source: {
          license: "custom-license",
          sourceRepo: "not a repo",
          sourceUrl: "https://source.example/item",
          party: "Fixture author",
          lastSynced: "invalid",
        },
      }),
    );
    expect(screen.getByText("custom-license")).toHaveAttribute("lang", "en");
    expect(screen.getByText("not a repo")).not.toHaveAttribute("href");
    expect(screen.queryByText(/visitOriginal/)).toBeNull();
  });

  it("renders registered attribution, original links, dates, and malformed source text", async () => {
    const { rerender } = render(
      await AttributionFooter({
        locale: "en",
        className: "credit",
        source: {
          license: "mit",
          sourceRepo: "system-design-primer",
          sourceUrl: "http://source.example/original",
          party: "Fixture author",
          lastSynced: "2026-09-26",
        },
      }),
    );
    expect(screen.getByText(/visitOriginal/).closest("a")).toHaveAttribute(
      "href",
      "http://source.example/original",
    );
    expect(
      screen.getByText(/lastChecked/).parentElement?.querySelector("time"),
    ).toHaveAttribute("datetime", "2026-09-26T00:00:00.000Z");
    expect(document.querySelector("footer.credit")).toBeTruthy();
    rerender(
      await AttributionFooter({
        locale: "en",
        source: {
          license: "custom-license",
          sourceRepo: "%%% malformed %%%",
          sourceUrl: "%%% malformed %%%",
          party: "Fixture author",
        },
      }),
    );
    expect(screen.getByText("%%% malformed %%%")).not.toHaveAttribute("href");
    expect(screen.queryByText(/visitOriginal/)).toBeNull();
  });

  it("renders a preserved upstream notice in expandable attribution details", async () => {
    render(
      await AttributionFooter({
        locale: "en",
        source: {
          license: "mit",
          sourceRepo: "owner/repo",
          sourceUrl: "https://source.example/item",
          party: "Fixture author",
          notice: "Synthetic upstream notice",
        },
      }),
    );
    expect(screen.getByText("Synthetic upstream notice")).toBeInTheDocument();
    expect(document.querySelector("details > summary")).toHaveTextContent(
      /noticeText/,
    );
  });

  it.each(["standard", "share-alike", "link-only"] as const)(
    "renders the %s license notice with visible policy copy",
    async (variant) => {
      render(
        await LicenseNotice({
          locale: "en",
          variant,
          license: variant === "standard" ? "mit" : "cc-by-sa-4.0",
          work: "Synthetic work",
          author: "Fixture author",
        }),
      );
      expect(screen.getByRole("complementary")).toHaveAccessibleName(
        /license|shareAlikeTitle/,
      );
      expect(screen.getByText(/noEndorsement/)).toBeVisible();
      if (variant === "link-only")
        expect(screen.queryByRole("link")).toBeNull();
      else
        expect(screen.getByRole("link")).toHaveAttribute(
          "rel",
          expect.stringContaining("license"),
        );
    },
  );

  it("labels imported English content in localized chrome", async () => {
    render(await SourceLanguageNotice({ locale: "ar" }));
    expect(screen.getByRole("note")).toHaveTextContent(
      "prepkit.attribution.sourceLanguageEnglish",
    );
  });

  it("renders a custom unlinked license and malformed AI-policy evidence", async () => {
    const { rerender } = render(
      await LicenseNotice({
        locale: "en",
        variant: "standard",
        license: "custom-license",
        work: "Fixture",
        author: "Fixture",
        className: "notice",
      }),
    );
    expect(screen.getByText("custom-license")).not.toHaveAttribute("href");
    expect(screen.getByRole("complementary")).toHaveClass("notice");
    rerender(
      await AiPolicyNotice({
        locale: "en",
        status: "yes",
        verification: "unverified",
        sourceUrl: "not a URL",
        sourceDate: "invalid",
        lastChecked: null,
        stale: false,
      }),
    );
    expect(screen.getByText(/noSourceDate/)).toBeVisible();
    expect(screen.queryByRole("link", { name: /viewSource/ })).toBeNull();
    rerender(
      await AiPolicyNotice({
        locale: "en",
        status: "yes",
        verification: "verified",
        sourceUrl: null,
        sourceDate: null,
        lastChecked: "invalid",
        stale: false,
      }),
    );
    expect(screen.queryByRole("link", { name: /viewSource/ })).toBeNull();
  });

  it.each(["yes", "some_rounds", "no", "unknown"] as const)(
    "renders AI-policy status %s, dates, source, and recruiter disclaimer",
    async (status) => {
      render(
        await AiPolicyNotice({
          locale: "ar",
          status,
          verification:
            status === "yes"
              ? "verified"
              : status === "no"
                ? "secondhand"
                : "unverified",
          sourceUrl:
            status === "unknown"
              ? "javascript:blocked"
              : "https://policy.example/evidence",
          sourceDate: status === "unknown" ? null : "2026-09-01",
          lastChecked: status === "no" ? null : "2026-09-26",
          stale: status === "some_rounds",
        }),
      );
      expect(
        screen.getByText(`prepkit.companies.allowsAI.${status}`),
      ).toBeVisible();
      expect(screen.getByText(/confirmWithRecruiter/)).toBeVisible();
      if (status === "some_rounds")
        expect(screen.getByText(/policy.stale/)).toBeVisible();
      if (status === "unknown")
        expect(screen.queryByRole("link", { name: /viewSource/ })).toBeNull();
      else
        expect(
          screen.getByRole("link", { name: /viewSource/ }),
        ).toHaveAttribute("href", "https://policy.example/evidence");
    },
  );

  it("renders all checklist states, progress semantics, links, controls, and empty input", async () => {
    const { rerender } = render(
      await ProgressChecklist({
        locale: "en",
        title: "Roadmap",
        headingLevel: 3,
        items: [
          { id: "a", label: "Done", state: "done", href: "/done" },
          {
            id: "b",
            label: "Working",
            state: "inProgress",
            control: <button type="button">Toggle</button>,
          },
          { id: "c", label: "Later", state: "notStarted" },
        ],
      }),
    );
    expect(
      screen.getByRole("heading", { level: 3, name: "Roadmap" }),
    ).toBeVisible();
    expect(screen.getByRole("progressbar")).toHaveAttribute("max", "3");
    expect(screen.getByRole("progressbar")).toHaveAttribute("value", "1");
    expect(screen.getByRole("link", { name: /Done/ })).toHaveClass("min-h-11");
    expect(screen.getByRole("button", { name: "Toggle" })).toBeVisible();
    rerender(
      await ProgressChecklist({ locale: "ar", title: "فارغ", items: [] }),
    );
    expect(screen.getByRole("progressbar")).toHaveAttribute("max", "1");
  });

  it("renders every state with correct live-region and heading semantics", () => {
    const kinds: StateKind[] = [
      "empty",
      "error",
      "recovery",
      "denied",
      "notFound",
      "unavailable",
      "expired",
      "offline",
    ];
    for (const [index, kind] of kinds.entries()) {
      const { unmount } = render(
        <StatePanel
          kind={kind}
          title={`State ${kind}`}
          body="Helpful detail"
          headingLevel={index % 3 === 0 ? 1 : index % 3 === 1 ? 2 : 3}
          live
          primaryAction={<button type="button">Retry</button>}
          secondaryAction={<a href="/home">Home</a>}
        >
          Extra
        </StatePanel>,
      );
      expect(
        screen.getByRole(kind === "error" ? "alert" : "status"),
      ).toBeVisible();
      expect(screen.getByText("Helpful detail")).toBeVisible();
      expect(screen.getByText("Extra")).toBeVisible();
      unmount();
    }
    render(<StatePanel kind="empty" title="Quiet" />);
    expect(screen.getByText("Quiet").closest("section")).not.toHaveAttribute(
      "role",
    );
  });

  it("renders reduced-motion skeletons, row count, and accessible loading status", () => {
    render(<Skeleton className="shape" />);
    expect(document.querySelector(".shape")).toHaveClass(
      "motion-reduce:animate-none",
    );
    render(
      <LoadingRegion label="Loading resources" rows={2} className="region" />,
    );
    expect(screen.getByRole("status")).toHaveTextContent("Loading resources");
    expect(document.querySelector(".region")).toHaveAttribute(
      "aria-busy",
      "true",
    );
    expect(document.querySelectorAll(".region > div")).toHaveLength(2);
  });

  it("keeps failed confirmations open, handles rejection, and closes on success", async () => {
    const onConfirm = vi
      .fn<() => Promise<boolean | undefined>>()
      .mockResolvedValueOnce(false)
      .mockRejectedValueOnce(new Error("synthetic"))
      .mockResolvedValueOnce(undefined);
    render(
      <ConfirmDialog
        trigger={<button type="button">Open</button>}
        title="Confirm action"
        description="This is consequential"
        confirmLabel="Confirm"
        cancelLabel="Cancel"
        pendingLabel="Working"
        errorLabel="Try again"
        destructive
        onConfirm={onConfirm}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Open" }));
    expect(await screen.findByRole("alertdialog")).toBeVisible();
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus(),
    );
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Try again");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "Open" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    await waitFor(() => expect(onConfirm).toHaveBeenCalledTimes(2));
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  });

  it("uses the primary action and cannot dismiss while confirmation is pending", async () => {
    let finish: ((value?: boolean) => void) | undefined;
    const onConfirm = vi.fn(
      () =>
        new Promise<boolean | undefined>((resolve) => {
          finish = resolve;
        }),
    );
    render(
      <ConfirmDialog
        trigger={<button type="button">Open safe</button>}
        title="Confirm safe action"
        description="Synthetic action"
        confirmLabel="Save"
        cancelLabel="Cancel"
        pendingLabel="Saving"
        errorLabel="Try again"
        onConfirm={onConfirm}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Open safe" }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByRole("button", { name: "Saving" })).toHaveClass(
      "pk-btn-primary",
    );
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.getByRole("alertdialog")).toBeVisible();
    finish?.(undefined);
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  });
});
