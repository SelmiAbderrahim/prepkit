import { renderToReadableStream } from "react-dom/server.browser";
import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getMessages: vi.fn(),
  clientMessages: vi.fn(),
}));

vi.mock("next-intl/server", () => ({ getMessages: mocks.getMessages }));
vi.mock("@/lib/i18n/client-messages", () => ({
  prepkitClientMessages: mocks.clientMessages,
}));
vi.mock("@/components/locale-messages", () => ({
  LocaleMessages: ({
    locale,
    messages,
    children,
  }: {
    locale: string;
    messages: Record<string, unknown>;
    children: React.ReactNode;
  }) => (
    <section data-locale={locale} data-messages={JSON.stringify(messages)}>
      {children}
    </section>
  ),
}));
vi.mock("@/components/query-providers", () => ({
  QueryProviders: ({ children }: { children: React.ReactNode }) => (
    <div data-query-provider>{children}</div>
  ),
}));

import { MemberActionsBoundary } from "./member-boundary";

async function html(node: React.ReactNode) {
  const stream = await renderToReadableStream(node);
  await stream.allReady;
  return new Response(stream).text();
}

describe("MemberActionsBoundary", () => {
  it("merges detail messages with the client catalog around server children", async () => {
    mocks.getMessages.mockResolvedValue({
      prepkit: {
        detail: {
          actions: { save: "Synthetic action" },
          question: { body: "Server-only question copy" },
        },
        ui: { status: { saving: "Synthetic saving" } },
      },
    });
    mocks.clientMessages.mockReturnValue({
      prepkit: { shell: "Synthetic shell", ui: { tier: "Synthetic tier" } },
    });
    const markup = await html(
      await MemberActionsBoundary({
        locale: "ar",
        children: <p>server child</p>,
      }),
    );
    expect(markup).toContain('data-locale="ar"');
    expect(markup).toContain("Synthetic shell");
    expect(markup).toContain("Synthetic action");
    // Prompt 70 P1-2: only the client sections of prepkit.detail travel.
    expect(markup).not.toContain("Server-only question copy");
    // Prompt 62 P1-30: the inline save slot's copy reaches the client.
    expect(markup).toContain("Synthetic saving");
    expect(markup).toContain("Synthetic tier");
    expect(markup).toContain("data-query-provider");
    expect(markup).toContain("server child");
  });

  it("sends only the requested detail sections (prompt 70 P1-2)", async () => {
    mocks.getMessages.mockResolvedValue({
      prepkit: { detail: { actions: { a: "A" }, timeline: { t: "T" } } },
    });
    mocks.clientMessages.mockReturnValue({});
    const markup = await html(
      await MemberActionsBoundary({
        locale: "en",
        sections: ["actions"],
        children: "child",
      }),
    );
    expect(markup).toContain(
      "&quot;actions&quot;:{&quot;a&quot;:&quot;A&quot;}",
    );
    expect(markup).not.toContain("timeline");
  });

  it("uses empty message objects when optional namespaces are absent", async () => {
    mocks.getMessages.mockResolvedValue({});
    mocks.clientMessages.mockReturnValue({});
    const markup = await html(
      await MemberActionsBoundary({ locale: "en", children: "child" }),
    );
    expect(markup).toContain(
      "&quot;prepkit&quot;:{&quot;detail&quot;:{&quot;actions&quot;:{},&quot;progress&quot;:{},&quot;timeline&quot;:{}},&quot;ui&quot;:{&quot;status&quot;:{},&quot;form&quot;:{}}}",
    );
  });
});
