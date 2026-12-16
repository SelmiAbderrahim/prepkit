import { z } from "zod";

import { interviewText, questionFingerprintText } from "./interview";

/**
 * An ordered question plan for one practice session (prompt 67). The server
 * stores it and hands it to the interviewer as untrusted data.
 */
export const QUESTION_PLAN_MAX = 12;

const planText = interviewText.pipe(z.string().max(2000));
export const plannedQuestion = z
  .object({
    id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/),
    text: planText,
    followUps: z.array(planText.pipe(z.string().max(400))).max(3),
    /** The dimension the question probes, if the planner named one. */
    dimension: z
      .string()
      .regex(/^[a-z][a-z0-9_]{0,39}$/)
      .nullable(),
    source: z
      .object({
        kind: z.enum(["catalog", "original", "generated"]),
        /** Database id of a catalog or original question. */
        id: z.string().uuid().nullable(),
        topicId: z.string().max(80).nullable(),
      })
      .strict(),
  })
  .strict();
export type PlannedQuestion = z.infer<typeof plannedQuestion>;

export const questionPlan = z
  .object({
    version: z.literal(1),
    items: z
      .array(plannedQuestion)
      .min(1)
      .max(QUESTION_PLAN_MAX)
      .refine(
        (items) => new Set(items.map((item) => item.id)).size === items.length,
      ),
  })
  .strict();
export type QuestionPlan = z.infer<typeof questionPlan>;

/**
 * Words of a normalized text. Scripts written without spaces (Chinese,
 * Japanese) become two-character pieces, so overlap still means something.
 */
function pieces(normalized: string): Set<string> {
  const out = new Set<string>();
  for (const word of normalized.split(" ")) {
    if (!word) continue;
    if (/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(word)) {
      const chars = [...word];
      if (chars.length === 1) out.add(word);
      for (let i = 0; i + 1 < chars.length; i++)
        out.add(`${chars[i]}${chars[i + 1]}`);
    } else out.add(word);
  }
  return out;
}

/** Share of a planned question that a reply must repeat to count as it. */
export const PLANNED_OVERLAP = 0.8;

/**
 * True when an interviewer reply restates one of the session's planned
 * questions. Such a reply is exempt from the last-40 repeat check: a re-run
 * of a job round asks the same questions on purpose. Any other reply in the
 * session, and every reply in a session without a plan, is still checked.
 */
export function restatesPlannedQuestion(
  reply: string,
  plan: QuestionPlan | null,
): boolean {
  if (!plan) return false;
  const text = questionFingerprintText(reply);
  if (!text) return false;
  const have = pieces(text);
  return plan.items.some((item) => {
    const question = questionFingerprintText(item.text);
    if (!question) return false;
    if (text.includes(question)) return true;
    const wanted = pieces(question);
    // Very short questions share too many words by chance.
    if (wanted.size < 4) return false;
    let shared = 0;
    for (const piece of wanted) if (have.has(piece)) shared++;
    return shared / wanted.size >= PLANNED_OVERLAP;
  });
}
