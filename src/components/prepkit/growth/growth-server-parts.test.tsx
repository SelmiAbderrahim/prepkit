import { render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";

const { getTranslations, getMessages, prepkitClientMessages } = vi.hoisted(
  () => ({
    getTranslations: vi.fn(
      async ({ namespace }: { namespace: string }) =>
        (key: string) =>
          `${namespace}.${key}`,
    ),
    getMessages: vi.fn(async () => ({
      prepkit: {
        shared: { retained: "Retained" },
        registries: { one: "One" },
        growth: {
          newsletter: { title: "Newsletter" },
          badge: { title: "Badge" },
        },
      },
    })),
    prepkitClientMessages: vi.fn(() => ({
      prepkit: { shared: { retained: "Retained" } },
    })),
  }),
);

vi.mock("next-intl/server", () => ({ getTranslations, getMessages }));
vi.mock("@/lib/i18n/client-messages", () => ({ prepkitClientMessages }));
vi.mock("@/components/locale-messages", () => ({
  LocaleMessages: ({
    locale,
    messages,
    children,
  }: {
    locale: string;
    messages: unknown;
    children: ReactNode;
  }) => (
    <div data-locale={locale} data-messages={JSON.stringify(messages)}>
      {children}
    </div>
  ),
}));

import { GrowthBoundary } from "./growth-boundary";
import { newsletterSignupProps } from "./newsletter-section";

describe("server-rendered growth helpers", () => {
  it("resolves every newsletter label server-side", async () => {
    const props = await newsletterSignupProps({
      locale: "ar",
      surface: "detail",
      compact: true,
    });
    expect(props).toMatchObject({
      locale: "ar",
      surface: "detail",
      privacyHref: "/ar/legal/privacy",
      compact: true,
    });
    expect(Object.keys(props.labels)).toHaveLength(17);
    expect(props.labels.title).toBe("prepkit.growth.newsletter.title");
  });

  it("uses the non-compact default", async () => {
    await expect(
      newsletterSignupProps({ locale: "en", surface: "home" }),
    ).resolves.toMatchObject({ compact: false });
  });

  it("passes only requested growth and extra namespaces to the client boundary", async () => {
    render(
      await GrowthBoundary({
        locale: "ar",
        namespaces: ["newsletter"],
        extra: ["registries", "absent"],
        children: <span>Child</span>,
      }),
    );
    const boundary = screen.getByText("Child").parentElement;
    expect(boundary).toHaveAttribute("data-locale", "ar");
    expect(JSON.parse(boundary?.getAttribute("data-messages") ?? "{}")).toEqual(
      {
        prepkit: {
          shared: { retained: "Retained" },
          registries: { one: "One" },
          absent: {},
          growth: { newsletter: { title: "Newsletter" } },
        },
      },
    );
  });

  it("adds requested prepkit.ui sections for shared form pieces (P1-32)", async () => {
    getMessages.mockResolvedValueOnce({
      prepkit: {
        ui: { form: { counterOf: "{count}/{max}" }, other: { x: "X" } },
        growth: { submit: { title: "Submit" } },
      },
    } as never);
    prepkitClientMessages.mockReturnValueOnce({
      prepkit: { ui: { tier: { free: "Free" } } },
    } as never);
    render(
      await GrowthBoundary({
        locale: "en",
        namespaces: ["submit"],
        ui: ["form", "missing"],
        children: <span>Form child</span>,
      }),
    );
    const boundary = screen.getByText("Form child").parentElement;
    expect(JSON.parse(boundary?.getAttribute("data-messages") ?? "{}")).toEqual(
      {
        prepkit: {
          ui: {
            tier: { free: "Free" },
            form: { counterOf: "{count}/{max}" },
            missing: {},
          },
          growth: { submit: { title: "Submit" } },
        },
      },
    );
  });

  it("fails closed to empty namespaces when a catalog subtree is absent", async () => {
    getMessages.mockResolvedValueOnce({} as never);
    prepkitClientMessages.mockReturnValueOnce({} as never);
    render(
      await GrowthBoundary({
        locale: "en",
        namespaces: ["badge"],
        extra: ["missing"],
        children: <span>Fallback child</span>,
      }),
    );
    const boundary = screen.getByText("Fallback child").parentElement;
    expect(JSON.parse(boundary?.getAttribute("data-messages") ?? "{}")).toEqual(
      {
        prepkit: { missing: {}, growth: { badge: {} } },
      },
    );
  });
});
