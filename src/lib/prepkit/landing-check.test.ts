import { describe, expect, it } from "vitest";

import en from "../../../messages/en.json";
import { INTERVIEW_MODES } from "./interview";
import {
  LANDING_CHECK_SIGNALS,
  checkLandingAnswer,
  hasCueScript,
  landingSentences,
} from "./landing-check";

const samples = en.prepkit.landing.samples;

describe("landing quick check", () => {
  it("returns the four signals of each mode, in order", () => {
    for (const mode of INTERVIEW_MODES) {
      const { signals } = checkLandingAnswer({
        mode,
        answer: samples[mode].answer,
        locale: "en",
      });
      expect(signals.map((s) => s.id)).toEqual([
        ...LANDING_CHECK_SIGNALS[mode],
      ]);
    }
  });

  it("finds signals in each English sample answer and quotes them exactly", () => {
    for (const mode of INTERVIEW_MODES) {
      const answer = samples[mode].answer;
      const { signals } = checkLandingAnswer({ mode, answer, locale: "en" });
      const found = signals.filter((s) => s.status === "found");
      expect(found.length, mode).toBeGreaterThanOrEqual(2);
      for (const signal of found) {
        expect(signal.quote).not.toBeNull();
        expect(answer.includes(signal.quote ?? "\u0000")).toBe(true);
      }
    }
  });

  it("detects complexity notation and scale numbers without keywords", () => {
    const technical = checkLandingAnswer({
      mode: "technical",
      answer: "Fais une passe. Ça donne O(n log n).",
      locale: "fr",
    }).signals.find((s) => s.id === "complexity");
    expect(technical).toMatchObject({
      status: "found",
      quote: "Ça donne O(n log n).",
    });
    const scale = checkLandingAnswer({
      mode: "system_design",
      answer: "We serve 1,000 rps today.",
      locale: "en",
    }).signals.find((s) => s.id === "scale");
    expect(scale?.status).toBe("found");
  });

  it("reports a missing signal with no quote", () => {
    const { signals } = checkLandingAnswer({
      mode: "behavioral",
      answer: "We shipped the project.",
      locale: "en",
    });
    expect(signals.find((s) => s.id === "ownAction")).toEqual({
      id: "ownAction",
      status: "missing",
      quote: null,
    });
    expect(signals.find((s) => s.id === "context")?.status).toBe("found");
  });

  it("separates 'I' from 'we' in Chinese and Cyrillic", () => {
    const zhTeamOnly = checkLandingAnswer({
      mode: "behavioral",
      answer: "我们团队在上线前有分歧。",
      locale: "zh",
    }).signals.find((s) => s.id === "ownAction");
    expect(zhTeamOnly?.status).toBe("missing");
    const zh = checkLandingAnswer({
      mode: "behavioral",
      answer: "我们团队在上线前有分歧。我写下了两个方案。下次我会更早沟通。",
      locale: "zh",
    }).signals;
    expect(zh.find((s) => s.id === "ownAction")).toMatchObject({
      status: "found",
      quote: "我写下了两个方案。",
    });
    expect(zh.find((s) => s.id === "reflection")?.status).toBe("found");
    const ru = checkLandingAnswer({
      mode: "behavioral",
      answer: "Я предложил тест. Задержка снизилась на 30%.",
      locale: "ru",
    }).signals;
    expect(ru.find((s) => s.id === "ownAction")?.quote).toBe(
      "Я предложил тест.",
    );
    expect(ru.find((s) => s.id === "result")?.status).toBe("found");
  });

  it("covers every locale's script", () => {
    const answers: Record<string, string> = {
      es: "Usaría un mapa hash para guardar cada valor.",
      de: "Ich würde eine Hash-Map verwenden.",
      ar: "سأستخدم خريطة هاش لحفظ كل قيمة.",
      ja: "ハッシュを使って各値を保存します。",
    };
    for (const [locale, answer] of Object.entries(answers)) {
      const approach = checkLandingAnswer({
        mode: "technical",
        answer,
        locale,
      }).signals.find((s) => s.id === "approach");
      expect(approach?.status, locale).toBe("found");
    }
  });

  it("marks keyword signals not checked for a script without cue tables", () => {
    const answer = "우리 팀은 출시 전에 의견이 달랐습니다.";
    expect(hasCueScript(answer)).toBe(false);
    const { signals } = checkLandingAnswer({
      mode: "behavioral",
      answer,
      locale: "en",
    });
    expect(signals.every((s) => s.status === "not_checked")).toBe(true);
    // A script-independent pattern still counts.
    const scale = checkLandingAnswer({
      mode: "system_design",
      answer: "초당 1000 rps 입니다.",
      locale: "en",
    }).signals.find((s) => s.id === "scale");
    expect(scale?.status).toBe("found");
  });

  it("keeps sentences as exact substrings", () => {
    const answer = "First line.\nSecond line!  Third?";
    const parts = landingSentences(answer, "en");
    expect(parts).toEqual(["First line.", "Second line!", "Third?"]);
    for (const part of parts) expect(answer.includes(part)).toBe(true);
  });
});
