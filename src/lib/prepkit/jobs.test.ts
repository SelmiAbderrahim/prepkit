import { describe, expect, it } from "vitest";

import {
  type GapPlan,
  type RoleBrief,
  applyBriefEdit,
  briefProblem,
  datedPlan,
  jobCreate,
  jobPostText,
  normalizeGapPlan,
  questionSetProblem,
  rankBankQuestions,
  resumeText,
  roundModes,
  stripContactLines,
  verifyBrief,
} from "./jobs";

const post =
  "We need a backend engineer.\nYou will design idempotent APIs in Go.\nKafka experience is a plus.";
const resume = "Built idempotent APIs in Go at a bank.";
const brief: RoleBrief = {
  postKind: "job_post",
  technical: true,
  title: "Backend engineer",
  company: null,
  seniority: { level: "mid", quote: "invented seniority line" },
  rounds: [{ type: "coding", quote: "not in the post" }],
  requirements: [
    {
      id: "r1",
      text: "Idempotent APIs",
      kind: "skill",
      importance: "must",
      quote: "You will design idempotent APIs in Go.",
      resumeQuote: "Built idempotent APIs in Go",
    },
    {
      id: "r2",
      text: "Kafka",
      kind: "experience",
      importance: "nice",
      quote: "Kafka experience is a plus.",
      resumeQuote: "Ran Kafka clusters",
    },
    {
      id: "r3",
      text: "Invented",
      kind: "skill",
      importance: "must",
      quote: "Ten years of Rust",
      resumeQuote: null,
    },
  ],
};

describe("role brief checks", () => {
  it("keeps only quotes found in their own source", () => {
    const verified = verifyBrief(brief, post, resume);
    expect(verified.requirements.map((item) => item.id)).toEqual(["r1", "r2"]);
    expect(verified.requirements[0]?.resumeQuote).toBe(
      "Built idempotent APIs in Go",
    );
    expect(verified.requirements[1]?.resumeQuote).toBeNull();
    expect(verified.seniority.quote).toBeNull();
    expect(verified.rounds[0]?.quote).toBeNull();
    // Without a resume, no resume quote survives.
    expect(
      verifyBrief(brief, post, null).requirements.every(
        (item) => item.resumeQuote === null,
      ),
    ).toBe(true);
  });

  it("asks for another try when most quotes are invented", () => {
    expect(briefProblem(brief, post)).toBeNull();
    expect(briefProblem(brief, "unrelated text")).toMatch(/not exact text/);
    expect(
      briefProblem({ ...brief, postKind: "not_a_job_post" }, "x"),
    ).toBeNull();
  });

  it("applies an edit without letting quotes change", () => {
    const edited = applyBriefEdit(brief, {
      title: "Payments backend engineer",
      company: "Acme",
      requirements: [
        { id: "r2", text: "Kafka at scale", importance: "must" },
        { id: "r9", text: "Smuggled", importance: "must" },
      ],
    });
    expect(edited.title).toBe("Payments backend engineer");
    expect(edited.requirements).toEqual([
      {
        ...brief.requirements[1],
        text: "Kafka at scale",
        importance: "must",
      },
    ]);
  });
});

describe("pasted text", () => {
  it("bounds length and refuses secrets anywhere in a long text", () => {
    expect(jobPostText.safeParse("short").success).toBe(false);
    expect(jobPostText.safeParse("x".repeat(20001)).success).toBe(false);
    expect(jobPostText.safeParse(`${"a ".repeat(100)}`).success).toBe(true);
    const secret = `sk-or-v1-${"a".repeat(30)}`;
    expect(jobPostText.safeParse(`${"a ".repeat(100)}${secret}`).success).toBe(
      false,
    );
    expect(
      resumeText.safeParse(`${"word ".repeat(3000)}${secret}`).success,
    ).toBe(false);
  });

  it("requires the current consent version", () => {
    const input = {
      requestId: "11111111-1111-4111-8111-111111111111",
      language: "en",
      jobPost: post.repeat(2),
      companyId: null,
      interviewDate: "2027-01-10",
      roundType: null,
      brief,
      includeResumeLines: false,
      resumeProvided: false,
      promptVersion: "role-brief@1",
    };
    expect(
      jobCreate.safeParse({ ...input, consent: "2026-12-13" }).success,
    ).toBe(true);
    expect(jobCreate.safeParse({ ...input, consent: "old" }).success).toBe(
      false,
    );
    expect(jobCreate.safeParse(input).success).toBe(false);
  });
});

describe("contact stripping", () => {
  it("removes contact lines and details and counts them", () => {
    const { text, removed } = stripContactLines(
      [
        "Maria Lopez",
        "maria@example.com | +1 (555) 010-2030",
        "linkedin.com/in/maria-lopez",
        "12 Baker Street, London",
        "Backend engineer, 2019-2024: payments in Go. Contact me at maria@example.com",
        "Increased throughput by 30% across 1200 services",
        "Phone: 020 7946 0958",
      ].join("\n"),
    );
    expect(text).toBe(
      [
        "Maria Lopez",
        "Backend engineer, 2019-2024: payments in Go. Contact me at",
        "Increased throughput by 30% across 1200 services",
      ].join("\n"),
    );
    // Two emails, two phone numbers, one profile URL, one street.
    expect(removed).toBe(6);
    expect(text).not.toMatch(/@|555|linkedin|Baker/);
  });

  it("handles a resume in another language than the post", () => {
    const spanish = [
      "Lucía Pérez",
      "lucia@example.com · +34 612 34 56 78",
      "Diseñé APIs idempotentes en Go para un banco.",
      "Teléfono: 612 34 56 78",
    ].join("\n");
    const { text, removed } = stripContactLines(spanish);
    expect(text).toBe(
      ["Lucía Pérez", "Diseñé APIs idempotentes en Go para un banco."].join(
        "\n",
      ),
    );
    expect(removed).toBe(3);
    // A Spanish resume quote counts as evidence for an English requirement
    // when it is an exact substring of the resume.
    const verified = verifyBrief(
      {
        ...brief,
        requirements: [
          {
            ...brief.requirements[0]!,
            resumeQuote: "Diseñé APIs idempotentes en Go",
          },
        ],
      },
      post,
      text,
    );
    expect(verified.requirements[0]?.resumeQuote).toBe(
      "Diseñé APIs idempotentes en Go",
    );
    expect(verified.requirements[0]?.resumeEvidence).toBe(true);
  });

  it("removes labelled and French numbers but keeps dates", () => {
    const { text, removed } = stripContactLines(
      [
        "Téléphone : 06 12 34 56 78",
        "Telefon: 030 1234567",
        "电话：138 0013 8000",
        "Released 12.03.2024, version 2.4.1, team of 12 in 3 countries.",
      ].join("\n"),
    );
    expect(text).toBe(
      "Released 12.03.2024, version 2.4.1, team of 12 in 3 countries.",
    );
    expect(removed).toBe(3);
  });

  it("keeps a resume without contact details unchanged", () => {
    const plain = "Led a migration to PostgreSQL 16.\nWrote the runbook.";
    expect(stripContactLines(plain)).toEqual({ text: plain, removed: 0 });
  });
});

describe("question sets and bank ranking", () => {
  const bankId = "3f1c2a4e-5b6d-4e7f-8a9b-0c1d2e3f4a5b";
  const question = (
    id: string,
    mode: "technical" | "behavioral",
    requirementId: string,
    bank: string | null = null,
  ) => ({
    id,
    mode,
    text: "Question text",
    followUps: [],
    requirementId,
    reason: "Because",
    bankId: bank,
    dimension: null,
  });

  it("flags unknown requirements and bank ids, and lists round modes", () => {
    const set = {
      questions: [
        question("q1", "behavioral", "r1"),
        question("q2", "technical", "r2", bankId),
      ],
      dimensions: [],
    };
    expect(questionSetProblem(set, brief, new Set([bankId]))).toBeNull();
    expect(questionSetProblem(set, brief, new Set())).toMatch(/q2/);
    expect(
      questionSetProblem(
        { ...set, questions: [question("q3", "technical", "r7")] },
        brief,
        new Set(),
      ),
    ).toMatch(/q3/);
    expect(roundModes(set)).toEqual(["technical", "behavioral"]);
  });

  it("ranks bank questions by words shared with the post", () => {
    const bank = [
      {
        id: "a",
        title: "Merge intervals",
        topicId: "intervals",
        mode: "technical" as const,
      },
      {
        id: "b",
        title: "Idempotent APIs under retries",
        topicId: "system-design",
        mode: "system_design" as const,
      },
      {
        id: "c",
        title: "Kafka consumer lag",
        topicId: "databases",
        mode: "system_design" as const,
      },
    ];
    expect(rankBankQuestions(post, bank).map((item) => item.id)).toEqual([
      "b",
      "c",
    ]);
    expect(rankBankQuestions(post, bank, 1)).toHaveLength(1);
  });
});

describe("gap plans", () => {
  const turn = "22222222-2222-4222-8222-222222222222";
  const turns = [
    { id: turn, role: "user", content: "I am not sure how keys expire." },
  ];
  const L = "listing:aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const step = { candidateId: L, why: "Covers it." };
  const plan: GapPlan = {
    gaps: [
      {
        id: "g9",
        title: "Kafka",
        severity: "low",
        requirementId: "r2",
        evidence: { kind: "missing_resume" },
        explanation: "Not shown.",
        nextSteps: [step],
      },
      {
        id: "g8",
        title: "Keys",
        severity: "high",
        requirementId: "r1",
        evidence: {
          kind: "answer",
          turnId: turn,
          excerpt: "not sure how keys expire",
        },
        explanation: "Unsure.",
        nextSteps: [
          step,
          {
            candidateId: "listing:bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
            why: "Invented.",
          },
        ],
      },
      {
        id: "g7",
        title: "Unknown",
        severity: "high",
        requirementId: "r8",
        evidence: { kind: "no_resume" },
        explanation: "x",
        nextSteps: [step],
      },
      {
        id: "g6",
        title: "Duplicate",
        severity: "high",
        requirementId: "r1",
        evidence: { kind: "no_resume" },
        explanation: "x",
        nextSteps: [step],
      },
    ],
    more: [],
  };
  const base = { brief, hasResume: true, turns, candidates: new Set([L]) };

  it("ranks, renumbers and drops unknown requirements and candidates", () => {
    const out = normalizeGapPlan(plan, base);
    expect(out.gaps.map((gap) => [gap.id, gap.requirementId])).toEqual([
      ["g1", "r1"],
      ["g2", "r2"],
    ]);
    expect(out.gaps[0]?.nextSteps).toEqual([step]);
    expect(out.more).toEqual([]);
  });

  it("turns an unfound quote into resume evidence", () => {
    const tampered = structuredClone(plan);
    tampered.gaps[1]!.evidence = {
      kind: "answer",
      turnId: turn,
      excerpt: "words never written",
    };
    expect(normalizeGapPlan(tampered, base).gaps[0]?.evidence).toEqual({
      kind: "not_shown",
    });
    // r1 has resume evidence, so practice simply has not shown it yet.
    expect(
      normalizeGapPlan(tampered, { ...base, hasResume: false }).gaps[0]
        ?.evidence,
    ).toEqual({ kind: "no_resume" });
  });
});

describe("dated plan", () => {
  const gap = (id: string, steps: number) => ({
    id,
    title: id,
    severity: "high" as const,
    nextSteps: Array.from({ length: steps }, (_, i) => ({
      candidateId: `drill:d${i}`,
      why: "w",
    })),
  });

  it("spreads steps before a practice round and a review day", () => {
    const days = datedPlan({
      today: "2026-12-13",
      interviewDate: "2026-12-18",
      gaps: [gap("g1", 2), gap("g2", 1)],
    });
    expect(days.map((day) => day.date)).toEqual([
      "2026-12-13",
      "2026-12-14",
      "2026-12-15",
      "2026-12-16",
      "2026-12-17",
    ]);
    expect(days.at(-1)?.items).toEqual([{ kind: "review" }]);
    expect(days.at(-2)?.items).toEqual([{ kind: "round" }]);
    expect(
      days.flatMap((day) => day.items).filter((item) => item.kind === "step"),
    ).toHaveLength(3);
    expect(days.slice(0, 3).every((day) => day.items.length === 1)).toBe(true);
  });

  it("crosses month and year ends in UTC", () => {
    const days = datedPlan({
      today: "2026-12-30",
      interviewDate: "2027-01-02",
      gaps: [gap("g1", 1)],
    });
    expect(days.map((day) => day.date)).toEqual([
      "2026-12-30",
      "2026-12-31",
      "2027-01-01",
    ]);
  });

  it("puts everything on one day when the interview is tomorrow, today or past", () => {
    for (const interviewDate of ["2026-12-14", "2026-12-13", "2026-12-01"]) {
      const days = datedPlan({
        today: "2026-12-13",
        interviewDate,
        gaps: [gap("g1", 2)],
      });
      expect(days).toHaveLength(1);
      expect(days[0]?.items.at(-1)).toEqual({ kind: "review" });
    }
  });

  it("works with two days and no steps", () => {
    const days = datedPlan({
      today: "2026-12-13",
      interviewDate: "2026-12-15",
      gaps: [],
    });
    expect(days).toEqual([
      { date: "2026-12-13", items: [] },
      { date: "2026-12-14", items: [{ kind: "review" }] },
    ]);
  });
});
