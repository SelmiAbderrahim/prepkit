import { createTranslator } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import en from "@/../messages/en.json";

vi.mock("next-intl/server", () => ({
  getTranslations: async ({
    locale,
    namespace,
  }: {
    locale: string;
    namespace: string;
  }) => createTranslator({ locale, messages: en, namespace } as never),
}));
vi.mock("./member-messages", () => ({
  MemberMessages: ({ children }: { children: unknown }) => children,
}));

import {
  type RubricHistoryRow,
  buildSkillProfile,
} from "@/lib/prepkit/skill-profile";

import { SkillProfileView } from "./skill-profile";

const row = (
  session: number,
  dimension: string,
  score: number | null,
  day: string,
): RubricHistoryRow => ({
  sessionId: `s${session}`,
  kind: "mock",
  dimension,
  scope: "core",
  status: score === null ? "not_assessed" : "assessed",
  score,
  evidence:
    score === null
      ? []
      : [{ turnId: `t${session}`, excerpt: `answer ${session}` }],
  topicId: null,
  gradedAt: `${day}T10:00:00.000Z`,
});

async function html(rows: RubricHistoryRow[], drills = { open: 2, due: 1 }) {
  return renderToStaticMarkup(
    await SkillProfileView({
      locale: "en",
      profile: buildSkillProfile(rows),
      drills,
    }),
  );
}

describe("skill profile view", () => {
  it("shows progress as evidence and names the weakest skill", async () => {
    const out = await html([
      row(1, "tradeoffs", 2, "2026-11-01"),
      row(2, "tradeoffs", 2, "2026-11-08"),
      row(3, "tradeoffs", 3, "2026-11-15"),
      row(4, "tradeoffs", 3, "2026-11-29"),
      row(1, "communication", 2, "2026-11-01"),
      row(2, "communication", 1, "2026-11-08"),
      row(3, "communication", 2, "2026-11-15"),
    ]);
    // The W.10 example: improving, so steady rather than weak.
    expect(out).toContain("Trade-off reasoning: 2, 2, 3, 3 over 4 weeks");
    expect(out).toContain("Your weakest skill right now: Communication.");
    expect(out).toContain("2 drills are open.");
    expect(out).toContain("answer 1");
    // No streaks, no loss framing.
    expect(out).not.toMatch(/streak|lose|lost|miss out|don.t break/i);
  });

  it("says when there is not enough data instead of calling a skill weak", async () => {
    const out = await html([
      row(1, "communication", 1, "2026-12-01"),
      row(2, "communication", null, "2026-12-02"),
    ]);
    expect(out).toContain("Not enough data yet (1 of 3 assessed scores)");
    expect(out).toContain(
      "No skill has three low assessed scores, so none is called weak yet.",
    );
  });

  it("starts empty before the first report", async () => {
    const out = await html([], { open: 0, due: 0 });
    expect(out).toContain(
      "Your profile starts with your first practice report.",
    );
  });
});
