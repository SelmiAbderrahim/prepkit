// @vitest-environment node
import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import {
  DRAFTING_WATCHED,
  draftingProblems,
  sentenceCount,
} from "../../../scripts/lib/legal-drafting.mjs";

/**
 * Prompt 70 P0-2: `scripts/check-prepkit-legal.mjs` refuses internal drafting
 * notes on public legal pages, in English and in every translation.
 */
const locales = ["en", "es", "fr", "de", "ar", "ru", "zh", "ja"] as const;
const legal = (locale: string) =>
  JSON.parse(readFileSync(`messages/${locale}.json`, "utf8")).prepkit.legal;
const english = legal("en");

/** The notes removed in prompt 70, one per locale, as they were published. */
const REMOVED: Record<(typeof locales)[number], [string, number, string]> = {
  en: [
    "privacy",
    1,
    "The operator must confirm the controller identity, obligations and legitimate-interest assessment.",
  ],
  es: [
    "privacy",
    3,
    "Copias de seguridad y registros del alojamiento requieren confirmación.",
  ],
  fr: [
    "security",
    1,
    "Contact et traitement nécessitent une revue de l’opérateur.",
  ],
  de: [
    "privacy",
    0,
    "Der Betreiber muss den Umgang mit Hosting-Protokollen und Sicherungskopien bestätigen.",
  ],
  ar: [
    "takedown",
    1,
    "تسجيل DMCA والإشعار المضاد والمواعيد المحلية تحتاج تأكيد المشغّل والمستشار.",
  ],
  ru: [
    "sub-processors",
    1,
    "Оператор должен подтвердить регионы, договорные роли, субобработчиков и гарантии передачи.",
  ],
  zh: ["privacy", 4, "部署地区、传输保障和欧盟或英国代表须经确认。"],
  ja: [
    "terms",
    2,
    "運営者情報と地域別の契約条件は確認が必要です。確認前に準拠法、仲裁条項、責任上限を設定しません。",
  ],
};

describe("legal drafting-note guard (prompt 70 P0-2)", () => {
  it.each(locales)("passes the shipped %s catalog", (locale) => {
    expect(draftingProblems(locale, legal(locale), english)).toEqual([]);
  });

  it.each(locales)("refuses a reintroduced %s drafting note", (locale) => {
    const catalog = legal(locale);
    const [slug, index, note] = REMOVED[locale];
    const section = catalog.pages[slug].sections[index];
    section.body = `${section.body} ${note}`;
    const problems = draftingProblems(locale, catalog, english);
    expect(problems.join("\n")).toContain(
      `pages.${slug}.sections.${index}.body`,
    );
  });

  it("refuses English drafting language anywhere in the legal namespace", () => {
    const catalog = legal("en");
    catalog.ui.contactHeading = "Contacts (requires operator confirmation)";
    expect(draftingProblems("en", catalog, english)).toContain(
      "ui.contactHeading: English drafting note",
    );
  });

  it("catches an extra sentence in a watched key even without a marker", () => {
    const catalog = legal("zh");
    const [slug, index] = DRAFTING_WATCHED[0] as [string, number];
    catalog.pages[slug].sections[index].body += "另一句话。";
    expect(draftingProblems("zh", catalog, english).join("\n")).toMatch(
      /sentences, expected/,
    );
  });

  it("counts sentences across scripts", () => {
    expect(sentenceCount("One. Two? Three!")).toBe(3);
    expect(sentenceCount("一。二。")).toBe(2);
    expect(sentenceCount("واحد. اثنان؟")).toBe(2);
    expect(
      sentenceCount("See /.well-known/security.txt. Version 2.0 holds."),
    ).toBe(2);
  });
});
