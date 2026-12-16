import { render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("next-intl", () => ({
  useLocale: () => "ar",
  useTranslations: () => (key: string, values?: Record<string, unknown>) =>
    `${key}${values ? ` ${Object.values(values).join(" ")}` : ""}`,
}));
vi.mock("@/lib/trpc/client", () => ({ trpc: {} }));
vi.mock("./use-member", () => ({
  useMemberMode: () => "guest",
  useGuestState: () => [{ kind: "loading" }, vi.fn()],
  useSignInHref: () => "/ar/sign-in",
}));

import { usePercentLabel } from "./roadmap-progress";

const RealNumberFormat = Intl.NumberFormat;

/**
 * JavaScriptCore (Safari, WebKit) resolves a bare `ar` tag to Arabic-Indic
 * digits, while Node and Chromium resolve it to Latin digits. Emulate that,
 * so the test proves the label pins its digits instead of trusting the
 * engine (prompt 62 V.1: React #418 on /ar roadmaps in WebKit).
 */
function emulateJavaScriptCore() {
  vi.spyOn(Intl, "NumberFormat").mockImplementation(((
    locales?: string | string[],
    options?: Intl.NumberFormatOptions,
  ) => {
    const tag = String(Array.isArray(locales) ? locales[0] : locales);
    const resolved = /^ar\b(?!.*-u-nu-)/.test(tag) ? `${tag}-u-nu-arab` : tag;
    return new RealNumberFormat(resolved, options);
  }) as unknown as typeof Intl.NumberFormat);
}

function Label({ done, total }: { done: number; total: number }) {
  return <p>{usePercentLabel()(done, total)}</p>;
}

afterEach(() => vi.restoreAllMocks());

describe("roadmap progress percent label digits", () => {
  it("renders the same Latin digits the server rendered, in every engine", () => {
    emulateJavaScriptCore();
    const { container, rerender } = render(<Label done={3} total={30} />);
    expect(container.textContent).toMatch(/10/);
    expect(container.textContent).not.toMatch(/[٠-٩]/);
    rerender(<Label done={1} total={269} />);
    expect(container.textContent).toMatch(/^percentBelowOne 1/);
    expect(container.textContent).not.toMatch(/[٠-٩]/);
  });
});
