import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import competencies from "../../../data/prepkit-seed/fde-question-competencies.json";
import { ORIGINAL_QUESTION_KINDS } from "./original-questions";

const ROLE = "forward-deployed-engineer";
const dir = path.join(process.cwd(), "data/prepkit-seed/original-questions");
type Question = {
  slug: string;
  kind: string;
  roleIds: string[];
  copies: Record<string, unknown>;
};
const all = readdirSync(dir)
  .filter((file) => file.endsWith(".json"))
  .flatMap(
    (file) =>
      (
        JSON.parse(readFileSync(path.join(dir, file), "utf8")) as {
          questions: Question[];
        }
      ).questions,
  );
const fde = all.filter((question) => question.roleIds[0] === ROLE);

// Employers, platforms and model brands an invented scenario must not name.
const REAL_NAMES =
  /\b(Palantir|OpenAI|Anthropic|Scale AI|Ramp|Cohere|ElevenLabs|Glean|Databricks|Snowflake|Salesforce|Google|Microsoft|Amazon|AWS|Azure|Meta|Facebook|Apple|Netflix|Uber|Airbnb|Stripe|IBM|Oracle|SAP|Accenture|Deloitte|McKinsey|Walmart|Tesla|Nvidia|Shopify|ServiceNow|Workday|ChatGPT|Claude|Gemini|GPT-\d|Llama ?\d|Mistral|Sierra|Harvey|Decagon)\b/;

// Prompt 65 Q.7: the Forward Deployed Engineering original-question batch.
describe("FDE original questions", () => {
  const map = competencies.questions as Record<string, number[]>;

  it("maps every FDE question, and only those, to competency rows", () => {
    expect(fde.length).toBeGreaterThanOrEqual(72);
    expect(fde).toHaveLength(96);
    expect(Object.keys(map).sort()).toEqual(
      fde.map((question) => question.slug).sort(),
    );
    expect(competencies.rows.map((row) => row.id)).toEqual(
      Array.from({ length: 14 }, (_, index) => index + 1),
    );
  });

  it("covers all 14 competency rows with at least 4 questions each", () => {
    const counts = new Map<number, number>();
    for (const rows of Object.values(map)) {
      expect(rows.length).toBeGreaterThan(0);
      for (const row of rows) counts.set(row, (counts.get(row) ?? 0) + 1);
    }
    for (const row of competencies.rows)
      expect(counts.get(row.id) ?? 0).toBeGreaterThanOrEqual(4);
  });

  it("uses all five question kinds", () => {
    expect(new Set(fde.map((question) => question.kind))).toEqual(
      new Set(ORIGINAL_QUESTION_KINDS),
    );
  });

  it("never names a real company in any locale", () => {
    for (const question of fde) {
      const text = JSON.stringify(question.copies);
      expect(text, question.slug).not.toMatch(REAL_NAMES);
      expect(text, question.slug).not.toMatch(/[–—]/);
      expect(Object.keys(question.copies).sort()).toEqual(
        ["ar", "de", "en", "es", "fr", "ja", "ru", "zh"].sort(),
      );
    }
  });
});
