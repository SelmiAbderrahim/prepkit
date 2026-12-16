import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string, values?: Record<string, unknown>) =>
    values ? `${key}:${Object.values(values).join("/")}` : key,
}));

import type { PracticeCompany } from "@/lib/prepkit/interview-ui";
import {
  CostEstimate,
  formatUsd,
  formatUsdPerMillion,
  perMillionTokens,
} from "./cost-estimate";
import { KeyConnect, OpenRouterKeyLink } from "./key-connect";
import { PracticePolicy, formatPolicyDate } from "./policy-panel";
import { ProviderPicker } from "./provider-picker";
import { SetupSettingsStep } from "./setup-settings-step";

afterEach(() => document.documentElement.removeAttribute("dir"));

describe("provider picker (P2.7, prompt 62 P1-11)", () => {
  it("shows OpenRouter only, plus a coming-soon line with an SF.3 tooltip", () => {
    const { container } = render(<ProviderPicker locale="en" />);
    expect(
      container.querySelector("[data-practice-provider-current]"),
    ).toHaveTextContent("providers.openrouter");
    // The other transports are not listed as cards or choices.
    expect(
      container.querySelectorAll("[data-practice-provider-unavailable]"),
    ).toHaveLength(0);
    expect(container.querySelector("details")).toBeNull();
    const more = screen.getByRole("button", {
      name: "comingSoonMore",
    });
    const tip = screen.getByRole("tooltip", { hidden: true });
    expect(tip).not.toBeVisible();
    // The tooltip is the button's description, so it reads without a pointer.
    expect(more).toHaveAccessibleDescription(
      "moreHelp:providers.openai, providers.anthropic, providers.google, and providers.ollama",
    );
    act(() => more.focus());
    expect(screen.getByRole("tooltip")).toBeVisible();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.getByRole("tooltip", { hidden: true })).not.toBeVisible();
  });

  it("lists the upcoming providers in Arabic list form under RTL", () => {
    document.documentElement.setAttribute("dir", "rtl");
    render(<ProviderPicker locale="ar" />);
    expect(screen.getByRole("tooltip", { hidden: true }).textContent).toMatch(
      /providers\.google و ?providers\.ollama/,
    );
  });
});

describe("cost estimate and prices (P2.5/P2.9, prompt 62 P1-14)", () => {
  it("formats exact decimal strings with Intl without float rounding", () => {
    expect(formatUsd("0.002", "en")).toBe("$0.002");
    expect(formatUsd("0.0000051", "en")).toBe("$0.0000051");
    expect(formatUsd("0.172", "en")).toBe("$0.172");
    expect(formatUsd("12.3456", "en")).toBe("$12.35");
    expect(formatUsd("0.002", "de")).toContain("0,002");
  });

  it("converts per-1,000 prices to per-1M exactly and rounds sensibly", () => {
    expect(perMillionTokens("0.0001")).toBe("0.1");
    expect(perMillionTokens("0.00075")).toBe("0.75");
    expect(perMillionTokens("0.002")).toBe("2");
    expect(perMillionTokens("0.000000015")).toBe("0.000015");
    expect(perMillionTokens("12")).toBe("12000");
    expect(formatUsdPerMillion("0.0001", "en")).toBe("$0.10");
    expect(formatUsdPerMillion("0.00375", "en")).toBe("$3.75");
    expect(formatUsdPerMillion("0.01", "en")).toBe("$10.00");
    expect(formatUsdPerMillion("0", "en")).toBe("$0.00");
    // Below a cent keeps two significant digits instead of reading $0.00.
    expect(formatUsdPerMillion("0.0000051234", "en")).toBe("$0.0051");
    expect(formatUsdPerMillion("0.0044", "de")).toMatch(/^4,40\s\$$/);
    expect(formatUsdPerMillion("0.0044", "ar")).toContain("US$");
  });

  it("shows separate input and output prices per 1M tokens, the estimate and its assumptions", () => {
    const { container } = render(
      <CostEstimate
        locale="en"
        option={{
          id: "vendor/model",
          label: "Vendor: Model",
          inputPricePer1k: "0.002",
          outputPricePer1k: "0.01",
          contextLength: 8192,
          outputLimit: "max_tokens",
          recommended: false,
        }}
      />,
    );
    expect(
      container.querySelector("[data-practice-cost-input]"),
    ).toHaveTextContent("$2.00");
    expect(
      container.querySelector("[data-practice-cost-output]"),
    ).toHaveTextContent("$10.00");
    expect(
      container.querySelector("[data-practice-cost-total]"),
    ).toHaveTextContent("about:$0.172");
    expect(
      container.querySelector("[data-practice-cost-assumptions]"),
    ).toHaveTextContent("assumptions:12/46,000/8,000");
    expect(screen.getByText("separate")).toBeVisible();
  });

  it("keeps unknown prices unknown", () => {
    const { container } = render(
      <CostEstimate
        locale="en"
        option={{
          id: "vendor/model",
          label: "Vendor: Model",
          inputPricePer1k: null,
          outputPricePer1k: "0.01",
          contextLength: null,
          outputLimit: null,
          recommended: false,
        }}
      />,
    );
    expect(
      container.querySelector("[data-practice-cost-input]"),
    ).toHaveTextContent("unknown");
    expect(
      container.querySelector("[data-practice-cost-total]"),
    ).toHaveTextContent("unknown");
    render(<CostEstimate locale="en" option={undefined} />);
  });
});

describe("key connect context (P2.9, prompt 62 P1-12)", () => {
  it("keeps charges, retention terms and the privacy disclosure, and wraps the key leaf", () => {
    render(
      <KeyConnect>
        <div data-testid="leaf" />
      </KeyConnect>,
    );
    // The key link moved next to the field; this frame keeps the rest.
    expect(screen.queryByRole("link", { name: /getKey/ })).toBeNull();
    const retention = screen.getByRole("link", { name: /retention/ });
    expect(retention).toHaveAttribute(
      "href",
      "https://openrouter.ai/docs/guides/privacy/data-collection",
    );
    expect(retention).toHaveAttribute("target", "_blank");
    expect(retention).toHaveTextContent("newTab");
    expect(screen.getByText("trust")).toBeVisible();
    expect(screen.getByText("charges")).toBeVisible();
    const summary = screen.getByText("details", { selector: "summary" });
    // SF.4 disclosure: no browser marker class, the global token chevron.
    expect(summary).not.toHaveClass("list-none");
    fireEvent.click(summary);
    expect(screen.getByText("keyHelp")).toBeVisible();
    expect(screen.getByTestId("leaf")).toBeInTheDocument();
  });

  it("offers the official key page as an external link that opens a new tab", () => {
    render(<OpenRouterKeyLink />);
    const link = screen.getByRole("link", { name: /getKey/ });
    expect(link).toHaveAttribute("href", "https://openrouter.ai/keys");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAccessibleName("getKey newTab");
  });
});

const noRole = "";
const backendRole = "wizard.roles.backend";
const company: PracticeCompany = {
  id: "c1",
  slug: "synthetic",
  name: "Synthetic Co",
  allowsAI: "some_rounds",
  policyStale: false,
  verificationStatus: "verified",
  policySourceUrl: "https://example.invalid/policy",
  sourcePublishedAt: "2026-04-22T00:00:00.000Z",
  verifiedAt: "2026-09-30T12:00:00.000Z",
};

describe("company AI policy (prompt 62 P1-9)", () => {
  it("formats the labelled source date with Intl in the reader's locale", () => {
    expect(formatPolicyDate("en-GB", company.sourcePublishedAt)).toBe(
      "22 Apr 2026",
    );
    expect(formatPolicyDate("en", company.sourcePublishedAt)).toBe(
      "Apr 22, 2026",
    );
    expect(formatPolicyDate("ar", company.sourcePublishedAt)).not.toMatch(
      /Apr/,
    );
    expect(formatPolicyDate("en", "not a date")).toBeNull();
    expect(formatPolicyDate("en", null)).toBeNull();
  });

  it("renders the inline panel: status, source link, source date, last checked and the recruiter reminder", () => {
    render(<PracticePolicy company={company} locale="en-GB" />);
    const panel = screen.getByRole("region", {
      name: /Synthetic Co\s*:\s*policy/,
    });
    expect(within(panel).getByText("allowsAI.some_rounds")).toBeVisible();
    const source = within(panel).getByRole("link", { name: /source/ });
    expect(source).toHaveAttribute("href", "https://example.invalid/policy");
    expect(source).toHaveAttribute("target", "_blank");
    const meta = panel.querySelector("[data-practice-policy-meta]");
    expect(meta).toHaveTextContent(
      /^source externalLink\.newTab · aiPolicy\.sourceDate:22 Apr 2026 · aiPolicy\.lastChecked:30 Sept? 2026$/,
    );
    expect(within(panel).getByText("recruiterNotice")).toBeVisible();
  });

  it("keeps unknown for a stale or unverified policy and drops an unsafe source", () => {
    const { container } = render(
      <PracticePolicy
        company={{
          ...company,
          policyStale: true,
          policySourceUrl: "javascript:alert(1)",
          sourcePublishedAt: "",
          verifiedAt: null,
        }}
        locale="en"
        compact
      />,
    );
    const compact = container.querySelector('[data-practice-policy="compact"]');
    expect(compact).toHaveTextContent("allowsAI.unknown");
    expect(compact).toHaveTextContent("aiPolicy.noSourceDate");
    expect(compact).toHaveTextContent("recruiterNotice");
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("renders inline under Target company in step 2, in RTL too", () => {
    document.documentElement.setAttribute("dir", "rtl");
    const { container } = render(
      <SetupSettingsStep
        language="ar"
        onLanguage={() => {}}
        companies={[company]}
        companyId="c1"
        onCompany={() => {}}
        role={noRole}
        onRole={() => {}}
        locale="ar"
      />,
    );
    const combobox = screen.getByRole("combobox", { name: "company" });
    const panel = container.querySelector('[data-practice-policy="inline"]');
    expect(panel).not.toBeNull();
    // Directly after the company field, before the role input.
    expect(
      combobox.compareDocumentPosition(panel as Element) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      (panel as Element).compareDocumentPosition(
        screen.getByLabelText("role"),
      ) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });
});

describe("step 2 chips and fields (prompt 62 P1-17)", () => {
  it("marks the selected role chip and No company with aria-pressed and the accent style", () => {
    const onRole = vi.fn();
    const onCompany = vi.fn();
    const view = render(
      <SetupSettingsStep
        language="en"
        onLanguage={() => {}}
        companies={[company]}
        companyId=""
        onCompany={onCompany}
        role={backendRole}
        onRole={onRole}
        locale="en"
      />,
    );
    expect(screen.getByLabelText("role")).toHaveAttribute(
      "placeholder",
      "wizard.rolePlaceholder",
    );
    const backend = screen.getByRole("button", {
      name: "wizard.roles.backend",
    });
    expect(backend).toHaveAttribute("aria-pressed", "true");
    expect(backend).toHaveClass("aria-pressed:bg-pk-accent-soft");
    expect(backend.querySelector("svg")).not.toBeNull();
    const frontend = screen.getByRole("button", {
      name: "wizard.roles.frontend",
    });
    expect(frontend).toHaveAttribute("aria-pressed", "false");
    expect(frontend.querySelector("svg")).toBeNull();
    fireEvent.click(frontend);
    expect(onRole).toHaveBeenCalledWith("wizard.roles.frontend");
    // Prompt 65 S.1: Forward Deployed Engineering is a practice role chip.
    const fde = screen.getByRole("button", { name: "wizard.roles.fde" });
    expect(fde).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(fde);
    expect(onRole).toHaveBeenCalledWith("wizard.roles.fde");
    const none = screen.getByRole("button", { name: "wizard.noCompany" });
    expect(none).toHaveAttribute("aria-pressed", "true");
    const pressedClass = none.className;
    // A chosen company keeps the same control; only the state changes.
    view.rerender(
      <SetupSettingsStep
        language="en"
        onLanguage={() => {}}
        companies={[company]}
        companyId="c1"
        onCompany={onCompany}
        role={noRole}
        onRole={onRole}
        locale="en"
      />,
    );
    const unpressed = screen.getByRole("button", { name: "wizard.noCompany" });
    expect(unpressed).toHaveAttribute("aria-pressed", "false");
    expect(unpressed.className).toBe(pressedClass);
    // The interview language uses the shared select look (SF.4).
    expect(screen.getByLabelText("language")).toHaveClass("cursor-pointer");
  });
});
