import { randomBytes, randomUUID } from "node:crypto";

import { type BrowserContext, type Page, expect } from "@playwright/test";

/**
 * Prompt 67 browser helpers. OpenRouter is answered in the browser from
 * each request's own untrusted payload, so no model and no PrepKit server
 * ever sees a real key. Every request to PrepKit's origin is recorded, so a
 * spec can prove what left the browser and when.
 */
export const PROVIDER_URL = "https://openrouter.ai/api/v1/chat/completions";
export const seedSecret = process.env.E2E_SEED_SECRET;
export const databaseUrl =
  process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;

export function syntheticKey(): string {
  return `sk-or-v1-${randomBytes(32).toString("hex")}`;
}

export async function seedMember(
  context: BrowserContext,
  extra: Record<string, unknown> = {},
): Promise<string> {
  expect(seedSecret, "E2E_SEED_SECRET is required").toBeTruthy();
  const email = `p67-${randomUUID().slice(0, 8)}@example.test`;
  const response = await context.request.post("/api/test/seed-session", {
    headers: { "x-e2e-seed-secret": seedSecret as string },
    data: { email, ...extra },
  });
  expect(response.ok()).toBe(true);
  return email;
}

type Message = { role: string; content: unknown };
const text = (content: unknown): string =>
  typeof content === "string"
    ? content
    : Array.isArray(content)
      ? content
          .map((part) =>
            part && typeof part === "object" && "text" in part
              ? String((part as { text: unknown }).text)
              : "",
          )
          .join("")
      : "";

export function sse(reply: string): string {
  const chunk = (delta: object, finish: string | null) =>
    `data: ${JSON.stringify({ id: "recorded", object: "chat.completion.chunk", created: 0, model: "recorded/text", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
  return `${chunk({ role: "assistant", content: reply }, null)}${chunk({}, "stop")}data: [DONE]\n\n`;
}
export function completion(content: string): string {
  return JSON.stringify({
    id: "recorded",
    object: "chat.completion",
    created: 0,
    model: "recorded/text",
    choices: [
      {
        index: 0,
        message: { role: "assistant", content },
        finish_reason: "stop",
      },
    ],
    usage: { prompt_tokens: 10, completion_tokens: 10, total_tokens: 20 },
  });
}

const assessed = (turnId: string, excerpt: string, score = 2) => ({
  status: "assessed",
  score,
  evidence: [{ turnId, excerpt }],
  tips: ["Name the trade-off before the fix."],
});
const none = () => ({
  status: "not_assessed",
  score: null,
  evidence: [],
  tips: [],
});

/** A reply built from the request alone, for each structured prompt. */
export function structuredReply(
  system: string,
  payload: Record<string, unknown>,
): unknown {
  if ("untrustedPairs" in payload) {
    // A review round: judge each given pair, quote the first finding.
    const pairs = payload.untrustedPairs as Array<{
      defectId: string;
      findingId: string;
    }>;
    const findings = payload.untrustedFindings as Array<{ what: string }>;
    const quote = findings[0]?.what.slice(0, 24) ?? "";
    const skip = {
      status: "not_assessed",
      score: null,
      evidence: [],
      tips: [],
    };
    return {
      pairs: pairs.map((pair) => ({
        ...pair,
        explanationCorrect: true,
        fixAcceptable: true,
      })),
      dimensions: {
        problem_framing: quote
          ? {
              status: "assessed",
              score: 3,
              evidence: [quote],
              tips: ["Name the input that breaks it."],
            }
          : skip,
        direction_quality: skip,
        verification: skip,
        code_judgment: skip,
        round_communication: skip,
      },
    };
  }
  if ("untrustedScript" in payload) {
    // A direct-and-verify round: quote the member's last prompt.
    const turns = payload.untrustedTranscript as Array<{
      role: string;
      content: string;
    }>;
    const quote =
      turns
        .filter((turn) => turn.role === "user")
        .at(-1)
        ?.content.slice(0, 24) ?? "";
    const skip = {
      status: "not_assessed",
      score: null,
      evidence: [],
      tips: [],
    };
    return {
      dimensions: {
        problem_framing: skip,
        direction_quality: quote
          ? {
              status: "assessed",
              score: 3,
              evidence: [quote],
              tips: ["Say why you reject it."],
            }
          : skip,
        verification: skip,
        code_judgment: skip,
        round_communication: skip,
      },
    };
  }
  if ("untrustedJobPost" in payload) {
    const post = String(payload.untrustedJobPost);
    const resume = payload.untrustedResume
      ? String(payload.untrustedResume)
      : "";
    const lines = post
      .split("\n")
      .filter((line) => /will|experience|you/i.test(line));
    return {
      postKind: "job_post",
      technical: true,
      title: post.split("\n")[0],
      company: null,
      seniority: { level: "senior", quote: null },
      rounds: [],
      requirements: lines.slice(0, 6).map((line, index) => ({
        id: `r${index + 1}`,
        text: line.slice(0, 60),
        kind: "skill",
        importance: index < 3 ? "must" : "nice",
        quote: line,
        resumeQuote:
          index === 0 && resume.includes("idempotent APIs")
            ? "idempotent APIs"
            : null,
      })),
    };
  }
  if ("untrustedBrief" in payload && "untrustedBank" in payload) {
    const brief = payload.untrustedBrief as {
      requirements: Array<{ id: string }>;
    };
    const ids = brief.requirements.map((item) => item.id);
    return {
      questions: Array.from({ length: 8 }, (_, index) => ({
        id: `q${index + 1}`,
        mode: index < 4 ? "system_design" : "behavioral",
        text: `Planned question ${index + 1}: how would you handle requirement ${ids[index % ids.length]}?`,
        followUps: [],
        requirementId: ids[index % ids.length],
        reason: "It probes this requirement.",
        bankId: null,
        dimension: index < 4 ? "job_1" : null,
      })),
      dimensions: [
        {
          key: "job_1",
          name: "Retry safety",
          description: "Keeps repeated requests safe.",
          levels: ["None.", "Names it.", "Mostly sound.", "Complete."],
        },
      ],
    };
  }
  if ("untrustedCandidates" in payload) {
    const brief = payload.untrustedBrief as {
      requirements: Array<{ id: string }>;
    };
    const answers = payload.untrustedAnswers as Array<{
      turnId: string;
      text: string;
    }>;
    const candidates = payload.untrustedCandidates as Array<{ id: string }>;
    const limit = /Explain only the (\d+) most serious/.exec(system)?.[1];
    const gaps = brief.requirements.map((item, index) => ({
      id: `g${index + 1}`,
      title: `Gap for ${item.id}`,
      severity: index === 0 ? "high" : "medium",
      requirementId: item.id,
      evidence:
        index === 0 && answers[0]
          ? {
              kind: "answer",
              turnId: answers[0].turnId,
              excerpt: answers[0].text.slice(0, 24),
            }
          : { kind: "missing_resume" },
      explanation: "Your answers have not shown this yet.",
      nextSteps: [
        {
          candidateId: candidates[0]?.id ?? "drill:tradeoffs",
          why: "It covers this.",
        },
      ],
    }));
    const full = limit ? gaps.slice(0, Number(limit)) : gaps;
    return {
      gaps: full,
      more: limit
        ? gaps
            .slice(Number(limit))
            .map(({ title, severity, requirementId }) => ({
              title,
              severity,
              requirementId,
            }))
        : [],
    };
  }
  if ("untrustedAnswer" in payload) {
    // A drill grade: one dimension, quoting the answer exactly.
    const answer = String(payload.untrustedAnswer);
    return {
      status: "assessed",
      score: 3,
      evidence: [answer.slice(0, 30)],
      tips: ["Put a number on the limit."],
      feedback: "You named the limit and the trade-off this time.",
    };
  }
  if ("untrustedTranscript" in payload) {
    const turns = payload.untrustedTranscript as Array<{
      id: string;
      role: string;
      content: string;
    }>;
    // The last member turn: an answer to a question, not the opener.
    const user = turns.filter((turn) => turn.role === "user").at(-1);
    const excerpt = user?.content.slice(0, 20) ?? "";
    const keys =
      /exactly these keys: ([a-z0-9_, ]+)\./.exec(system)?.[1]?.split(", ") ??
      [];
    return {
      correctness: none(),
      communication: none(),
      tradeoffs: user ? assessed(user.id, excerpt) : none(),
      ai_fluency: none(),
      notAssessed: user
        ? ["correctness", "communication", "ai_fluency"]
        : ["correctness", "communication", "tradeoffs", "ai_fluency"],
      ...(keys.length
        ? {
            extensions: Object.fromEntries(
              keys.map((key) => [
                key,
                user ? assessed(user.id, excerpt, 3) : none(),
              ]),
            ),
          }
        : {}),
    };
  }
  return {};
}

export type Capture = {
  provider: Array<{ kind: string; authorization: string }>;
  /** Bodies and URLs of every request to PrepKit's own origin. */
  origin: Array<{ url: string; body: string }>;
};

export async function stubProvider(
  context: BrowserContext,
  origin: string,
  replies: string[] = [],
): Promise<Capture> {
  const capture: Capture = { provider: [], origin: [] };
  context.on("request", (request) => {
    if (request.url().startsWith(origin))
      capture.origin.push({
        url: request.url(),
        body: request.postData() ?? "",
      });
  });
  await context.route(/^https:\/\/openrouter\.ai\//, async (route) => {
    const request = route.request();
    if (request.url() !== PROVIDER_URL)
      return route.fulfill({ status: 404, body: "unexpected path" });
    const body = (request.postDataJSON() ?? {}) as {
      stream?: boolean;
      messages?: Message[];
      max_tokens?: number;
    };
    const authorization = request.headers().authorization ?? "";
    if (body.stream) {
      capture.provider.push({ kind: "turn", authorization });
      return route.fulfill({
        status: 200,
        contentType: "text/event-stream",
        body: sse(
          replies.shift() ??
            `Next question ${randomUUID().slice(0, 6)}: what would you check first?`,
        ),
      });
    }
    const messages = body.messages ?? [];
    if (body.max_tokens === 1) {
      capture.provider.push({ kind: "test", authorization });
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: completion("OK"),
      });
    }
    const system = messages
      .filter((m) => m.role === "system")
      .map((m) => text(m.content))
      .join("\n");
    const user = messages
      .filter((m) => m.role === "user")
      .map((m) => text(m.content))
      .join("\n");
    let payload: Record<string, unknown> = {};
    try {
      payload = JSON.parse(user) as Record<string, unknown>;
    } catch {
      payload = {};
    }
    capture.provider.push({
      kind: Object.keys(payload)[0] ?? "unknown",
      authorization,
    });
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      // A fenced reply, which the structured helper must accept.
      body: completion(
        `\`\`\`json\n${JSON.stringify(structuredReply(system, payload))}\n\`\`\``,
      ),
    });
  });
  return capture;
}

/** Type a key into the one credential field on the page. */
export async function enterKey(page: Page, key: string) {
  const field = page.locator("#practice-secret");
  await field.waitFor({ timeout: 60_000 });
  await field.fill(key);
}
