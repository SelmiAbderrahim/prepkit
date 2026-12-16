import { render, screen, within } from "@testing-library/react";
import { createTranslator } from "next-intl";
import { describe, expect, it, vi } from "vitest";

import ar from "@/../messages/ar.json";
import en from "@/../messages/en.json";

vi.mock("next-intl/server", () => ({
  getTranslations: async ({
    locale,
    namespace,
  }: { locale: string; namespace: string }) =>
    createTranslator({
      locale,
      messages: (locale === "ar" ? ar : en) as never,
      namespace: namespace as never,
    }),
}));

import type { ValueBlocks as Data } from "@/server/prepkit/dashboard-blocks";
import { ValueBlocks } from "./value-blocks";

const show = async (data: Data, locale: "en" | "ar" = "en") =>
  render(<div>{await ValueBlocks({ locale, data })}</div>);

describe("dashboard value blocks", () => {
  it("renders nothing while every feature is off", async () => {
    const view = await show({});
    expect(view.container).toHaveTextContent("");
    expect(screen.queryByRole("heading")).toBeNull();
  });

  it("starts each flow from its empty state", async () => {
    await show({ nextInterview: null, dueToday: null, savedCompanies: [] });
    expect(
      screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent),
    ).toEqual(["Next interview", "Due today", "Saved companies"]);
    expect(
      screen.getByRole("link", { name: "Prepare for a job" }),
    ).toHaveAttribute("href", "/en/member/jobs/new");
    expect(
      screen.getByRole("link", { name: "Start a practice interview" }),
    ).toHaveAttribute("href", "/en/member/interviews");
    expect(
      screen.getByRole("link", { name: "Browse company policies" }),
    ).toHaveAttribute("href", "/en/companies/ai-policies");
  });

  it("shows only the blocks whose feature is on", async () => {
    await show({ dueToday: { due: 0, open: 3, minutes: 0 } });
    expect(screen.getAllByRole("heading", { level: 2 })).toHaveLength(1);
    expect(screen.getByText("Nothing is due today")).toBeVisible();
    expect(
      screen.getByRole("link", { name: "See all drills" }),
    ).toHaveAttribute("href", "/en/member/drills");
  });

  it("shows real values in English and Arabic", async () => {
    const data: Data = {
      nextInterview: {
        jobId: "j1",
        title: "Backend engineer",
        company: "Acme",
        date: "2027-01-05",
      },
      dueToday: { due: 2, open: 4, minutes: 10 },
      savedCompanies: [{ slug: "acme", name: "Acme", allowsAI: "some_rounds" }],
    };
    const view = await show(data);
    const interview = screen.getByRole("region", { name: "Next interview" });
    expect(interview).toHaveTextContent(
      "Backend engineerAcme · January 5, 2027",
    );
    expect(within(interview).getByRole("link")).toHaveAttribute(
      "href",
      "/en/member/jobs/j1",
    );
    expect(screen.getByRole("region", { name: "Due today" })).toHaveTextContent(
      "2 drills are dueAbout 10 minutes",
    );
    const saved = screen.getByRole("region", { name: "Saved companies" });
    expect(saved).toHaveTextContent("Allowed in some rounds");
    expect(within(saved).getByRole("link", { name: "Acme" })).toHaveAttribute(
      "href",
      "/en/companies/ai-policies#company-acme",
    );
    view.unmount();
    await show(data, "ar");
    expect(
      screen.getByText(ar.prepkit.member.valueBlocks.interview.title),
    ).toBeVisible();
    expect(screen.getByText(/تمرينان مستحقان/)).toBeVisible();
  });
});
