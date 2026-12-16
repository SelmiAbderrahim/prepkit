import { render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  setRequestLocale,
  prepkitMetadata,
  getShellViewer,
  newsletterSignupProps,
} = vi.hoisted(() => ({
  setRequestLocale: vi.fn(),
  prepkitMetadata: vi.fn((input: Record<string, unknown>) => input),
  getShellViewer: vi.fn(),
  newsletterSignupProps: vi.fn(async (input: Record<string, unknown>) => ({
    ...input,
    privacyHref: "/synthetic-privacy",
    labels: { title: "Newsletter form" },
  })),
}));

vi.mock("next-intl/server", () => ({
  setRequestLocale,
  getTranslations: vi.fn(
    async ({ namespace }: { namespace: string }) =>
      (key: string) =>
        `${namespace}.${key}`,
  ),
}));
vi.mock("@/lib/prepkit/metadata", () => ({ prepkitMetadata }));
vi.mock("@/server/prepkit/shell-viewer", () => ({ getShellViewer }));
vi.mock("@/components/prepkit/growth/newsletter-section", () => ({
  newsletterSignupProps,
}));
vi.mock("@/components/prepkit/growth/newsletter-signup", () => ({
  NewsletterSignup: (props: Record<string, unknown>) => (
    <output data-testid="newsletter-signup">{JSON.stringify(props)}</output>
  ),
}));
vi.mock("@/components/prepkit/growth/growth-boundary", () => ({
  GrowthBoundary: ({
    locale,
    namespaces,
    children,
  }: {
    locale: string;
    namespaces: string[];
    children: ReactNode;
  }) => (
    <div
      data-testid="growth-boundary"
      data-locale={locale}
      data-namespaces={namespaces.join(",")}
    >
      {children}
    </div>
  ),
}));
vi.mock("@/components/prepkit/growth/newsletter-confirm", () => ({
  NewsletterConfirm: ({ locale }: { locale: string }) => (
    <output data-testid="newsletter-confirm">{locale}</output>
  ),
}));
vi.mock("@/components/prepkit/growth/newsletter-preferences", () => ({
  NewsletterPreferences: (props: Record<string, unknown>) => (
    <output data-testid="newsletter-preferences">
      {JSON.stringify(props)}
    </output>
  ),
}));
vi.mock("@/components/prepkit/growth/submit-form", () => ({
  SubmitForm: (props: Record<string, unknown>) => (
    <output data-testid="submit-form">{JSON.stringify(props)}</output>
  ),
}));
vi.mock("@/components/prepkit/growth/submission-status", () => ({
  SubmissionStatusView: (props: Record<string, unknown>) => (
    <output data-testid="submission-status">{JSON.stringify(props)}</output>
  ),
}));
vi.mock("@/components/seo/json-ld", () => ({
  JsonLd: ({ data }: { data: unknown }) => (
    <output data-testid="json-ld">{JSON.stringify(data)}</output>
  ),
}));

import NewsletterConfirmPage, {
  generateMetadata as confirmMetadata,
} from "./newsletter/confirm/page";
import NewsletterPage, {
  generateMetadata as newsletterMetadata,
} from "./newsletter/page";
import NewsletterPreferencesPage, {
  generateMetadata as preferencesMetadata,
} from "./newsletter/preferences/page";
import NewsletterUnsubscribePage, {
  generateMetadata as unsubscribeMetadata,
} from "./newsletter/unsubscribe/page";
import SubmitPage, { generateMetadata as submitMetadata } from "./submit/page";
import SubmissionStatusPage, {
  generateMetadata as statusMetadata,
} from "./submit/status/page";

const params = (locale: string) => ({ params: Promise.resolve({ locale }) });

beforeEach(() => {
  vi.clearAllMocks();
  getShellViewer.mockResolvedValue({ status: "visitor" });
});

describe("prompt 41 public route metadata", () => {
  it.each([
    [newsletterMetadata, "/newsletter", "public", false],
    [submitMetadata, "/submit", "public", false],
    [confirmMetadata, "/newsletter/confirm", "private", true],
    [preferencesMetadata, "/newsletter/preferences", "private", true],
    [unsubscribeMetadata, "/newsletter/unsubscribe", "private", true],
    [statusMetadata, "/submit/status", "private", true],
  ] as const)(
    "builds locale-aware metadata for %s",
    async (generate, path, visibility, noReferrer) => {
      await generate(params("ar"));
      expect(setRequestLocale).toHaveBeenCalledWith("ar");
      expect(prepkitMetadata).toHaveBeenCalledWith(
        expect.objectContaining({ locale: "ar", path, visibility }),
      );
      if (noReferrer) {
        expect(prepkitMetadata).toHaveBeenCalledWith(
          expect.objectContaining({ noReferrer: true }),
        );
      }
    },
  );

  it("falls back to English for an unsupported locale", async () => {
    await newsletterMetadata(params("xx"));
    expect(setRequestLocale).toHaveBeenCalledWith("en");
  });
});

describe("prompt 41 public pages", () => {
  it("renders the localized newsletter explanation and compact form", async () => {
    render(await NewsletterPage(params("ar")));
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      "prepkit.growth.newsletter.pageTitle",
    );
    expect(newsletterSignupProps).toHaveBeenCalledWith({
      locale: "ar",
      surface: "newsletter_page",
      compact: true,
    });
    expect(screen.getByTestId("json-ld")).toHaveTextContent("/ar/newsletter");
    expect(screen.getByTestId("newsletter-signup")).toHaveTextContent(
      "newsletter_page",
    );
  });

  it.each([
    [NewsletterConfirmPage, "newsletter-confirm", "confirm"],
    [
      NewsletterPreferencesPage,
      "newsletter-preferences",
      "preferences,unsubscribe",
    ],
    [
      NewsletterUnsubscribePage,
      "newsletter-preferences",
      "preferences,unsubscribe",
    ],
    [SubmissionStatusPage, "submission-status", "status,submit,badge"],
  ] as const)(
    "renders private page boundary %#",
    async (Page, child, namespaces) => {
      render(await Page(params("ar")));
      expect(screen.getByRole("heading", { level: 1 })).toBeInTheDocument();
      expect(screen.getByTestId("growth-boundary")).toHaveAttribute(
        "data-namespaces",
        namespaces,
      );
      expect(screen.getByTestId(child)).toHaveTextContent("ar");
    },
  );

  it("marks the email unsubscribe page for automatic action", async () => {
    render(await NewsletterUnsubscribePage(params("en")));
    expect(screen.getByTestId("newsletter-preferences")).toHaveTextContent(
      '"autoUnsubscribe":true',
    );
  });

  it.each([
    ["visitor", false],
    ["member", true],
  ])(
    "renders zero-auth submit with viewer state %s",
    async (status, signedIn) => {
      getShellViewer.mockResolvedValue({ status });
      render(await SubmitPage(params("ar")));
      const serialized = screen.getByTestId("submit-form").textContent ?? "";
      expect(serialized).toContain(`"signedIn":${signedIn}`);
      expect(serialized).toContain("/ar/sign-in");
      expect(serialized).toContain('"types"');
      expect(serialized).toContain('"categories"');
      expect(screen.getByTestId("json-ld")).toHaveTextContent("/ar/submit");
    },
  );

  it("offers every directory category and an Other type, with the free note once (P1-32)", async () => {
    getShellViewer.mockResolvedValue({ status: "visitor" });
    render(await SubmitPage(params("en")));
    const props = JSON.parse(
      screen.getByTestId("submit-form").textContent ?? "{}",
    ) as {
      options: {
        types: { id: string; label: string }[];
        categories: { id: string; label: string }[];
      };
    };
    // Sub-categories (Data structures) were missing: the page used the
    // header's top-level list instead of the directory registry.
    expect(props.options.categories.map((item) => item.id)).toEqual([
      "algorithms",
      "data-structures",
      "system-design",
      "behavioral",
      "data-engineering",
    ]);
    expect(
      props.options.types.find((item) => item.id === "unknown")?.label,
    ).toBe("prepkit.growth.submit.typeOther");
    expect(screen.getAllByText("prepkit.growth.submit.freeNote")).toHaveLength(
      1,
    );
  });
});
