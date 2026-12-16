// @vitest-environment node
import { randomUUID } from "node:crypto";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

vi.mock("@/server/prepkit/interview-providers", () => ({
  eligibleInterviewModels: async () => ({
    models: [{ id: "recorded/text", label: "recorded" }],
    stale: false,
    fetchedAt: "2026-12-13T00:00:00.000Z",
  }),
}));

import { type ErrorKey, translateError } from "@/lib/i18n/errors";
import type { DrillGrade } from "@/lib/prepkit/drills";
import { __getEmailOutbox, __resetEmailOutbox } from "@/server/email";
import { exportAccountData } from "@/server/prepkit/account";
import { drillReminderSource } from "@/server/prepkit/drill-reminders";
import {
  completeInterviewTurn,
  createInterview,
  deleteInterview,
  finishInterview,
  prepareInterview,
  readInterview,
} from "@/server/prepkit/interview";
import { runNotifications } from "@/server/prepkit/notifications";
import type { Context } from "@/server/trpc/context";
import { drillsRouter } from "@/server/trpc/routers/drills";
import {
  MEMBERS,
  type MemberDb,
  assessed,
  coreReport,
  interviewSettings,
  openMemberDb,
} from "@/test/prepkit-member-db";

let h: MemberDb;
beforeAll(async () => {
  h = await openMemberDb();
}, 60_000);
beforeEach(async () => {
  await h.reset();
  round = 0;
});
afterEach(() => vi.unstubAllEnvs());
afterAll(() => h.close());

const db = () => h.db as never;
const caller = (userId: string) =>
  drillsRouter.createCaller({
    db: h.db,
    session: {
      user: { id: userId, email: `${userId}@example.invalid` },
      session: { id: "s", expiresAt: new Date("2099-01-01") },
    },
    locale: "en",
    t: (key: ErrorKey) => translateError(key, "en"),
    ip: null,
  } as unknown as Context);

const QUESTION = "How would you cache product pages during a flash sale?";
const WEAK = "I would add Redis, not sure about invalidation.";

let round = 0;
/** A finished mock interview whose report scored trade-offs 2. */
async function reported(userId: string) {
  // Interviewer replies must not repeat the last 40 questions.
  round++;
  const question = round === 1 ? QUESTION : `${QUESTION} (round ${round})`;
  const created = await createInterview(userId, interviewSettings(), db());
  const sessionId = created.session.id;
  const say = async (member: string, reply: string) => {
    const prep = { sessionId, requestId: randomUUID(), content: member };
    await prepareInterview(userId, prep, db());
    await completeInterviewTurn(userId, { ...prep, content: reply }, db());
  };
  await say("Hello, I am ready.", question);
  await say(WEAK, `Thanks, that is all for round ${round}.`);
  const transcript = (await readInterview(userId, sessionId, db())).transcript;
  const turn = transcript[2]!.id;
  await finishInterview(
    userId,
    sessionId,
    coreReport({
      tradeoffs: assessed(2, turn, "not sure about invalidation"),
      communication: assessed(3, turn, "I would add Redis"),
    }),
    db(),
  );
  return { sessionId, turn };
}

const grade = (over: Partial<DrillGrade> = {}): DrillGrade =>
  ({
    status: "assessed",
    score: 3,
    evidence: ["write-through cache"],
    tips: ["Put a number on the load you save."],
    feedback: "You named the trade-off this time.",
    ...over,
  }) as DrillGrade;
const ANSWER =
  "I would use a write-through cache with a 30 second TTL and accept stale prices.";

async function answer(
  userId: string,
  drillId: string,
  text = ANSWER,
  g: DrillGrade = grade(),
) {
  const c = caller(userId);
  const { sessionId } = await c.start({
    drillId,
    requestId: randomUUID(),
    model: "recorded/text",
  });
  const prep = { sessionId, requestId: randomUUID(), content: text };
  await prepareInterview(userId, prep, db());
  await completeInterviewTurn(userId, { ...prep, content: g.feedback }, db());
  return {
    sessionId,
    result: await c.submit({
      sessionId,
      grade: g,
      promptVersion: "drill-grade@1",
    }),
  };
}

const today = () => new Date().toISOString().slice(0, 10);
const tomorrow = () =>
  new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);

describe.sequential("drill creation from a report (W.3)", () => {
  it("makes one drill per drillable dimension scored 2 or lower, once", async () => {
    const { sessionId } = await reported(MEMBERS.first);
    const rows =
      await h.sql`select * from prepkit_drills where user_id = ${MEMBERS.first}`;
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      origin: "report",
      source_session_id: sessionId,
      dimension: "tradeoffs",
      question_text: QUESTION,
      weak_excerpt: "not sure about invalidation",
      source_score: 2,
      tips: ["Name the trade-off."],
      step: 0,
      state: "open",
    });
    expect(String(rows[0]!.due_day)).toContain(today().slice(0, 4));
    // A replayed report makes nothing new.
    const transcript = (await readInterview(MEMBERS.first, sessionId, db()))
      .transcript;
    await finishInterview(
      MEMBERS.first,
      sessionId,
      coreReport({
        tradeoffs: assessed(
          2,
          transcript[2]!.id,
          "not sure about invalidation",
        ),
        communication: assessed(3, transcript[2]!.id, "I would add Redis"),
      }),
      db(),
    );
    expect(
      await h.sql`select id from prepkit_drills where user_id = ${MEMBERS.first}`,
    ).toHaveLength(1);
    const overview = await caller(MEMBERS.first).overview();
    expect(overview.dueCount).toBe(1);
    expect(overview.openCount).toBe(1);
  });

  it("makes no drill while the weakness loop is off", async () => {
    vi.stubEnv("PREPKIT_FEATURE_WEAKNESS_LOOP", "false");
    await reported(MEMBERS.first);
    expect(
      await h.sql`select id from prepkit_drills where user_id = ${MEMBERS.first}`,
    ).toHaveLength(0);
    await expect(caller(MEMBERS.first).overview()).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });
});

describe.sequential("doing a drill (W.4, W.5)", () => {
  it("checks quotes, writes history and schedules", async () => {
    await reported(MEMBERS.first);
    const [drill] =
      await h.sql`select id from prepkit_drills where user_id = ${MEMBERS.first}`;
    const { sessionId, result } = await answer(MEMBERS.first, drill!.id);
    expect(result.attempt).toMatchObject({
      status: "assessed",
      score: 3,
      previousScore: 2,
      evidence: ["write-through cache"],
    });
    const [row] =
      await h.sql`select * from prepkit_drills where id = ${drill!.id}`;
    expect(row).toMatchObject({ step: 1, attempts: 1, last_score: 3 });
    expect(String(row!.due_day)).not.toBe(String(today()));
    const history =
      await h.sql`select kind, dimension, status, score from prepkit_rubric_scores where session_id = ${sessionId}`;
    expect(history).toEqual([
      { kind: "drill", dimension: "tradeoffs", status: "assessed", score: 3 },
    ]);
    const [session] =
      await h.sql`select status, kind, parent_session_id from prepkit_interview_sessions where id = ${sessionId}`;
    expect(session).toMatchObject({ status: "completed", kind: "drill" });
    // A retried submit returns the stored result; a different grade conflicts.
    await expect(
      caller(MEMBERS.first).submit({
        sessionId,
        grade: grade(),
        promptVersion: "drill-grade@1",
      }),
    ).resolves.toMatchObject({ attempt: { score: 3 } });
    await expect(
      caller(MEMBERS.first).submit({
        sessionId,
        grade: grade({ score: 4 }),
        promptVersion: "drill-grade@1",
      }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    // Done today: not due again until tomorrow.
    expect((await caller(MEMBERS.first).overview()).dueCount).toBe(0);
  });

  it("turns an invented quote into not assessed and brings the drill back tomorrow", async () => {
    await reported(MEMBERS.first);
    const [drill] =
      await h.sql`select id from prepkit_drills where user_id = ${MEMBERS.first}`;
    const { result } = await answer(
      MEMBERS.first,
      drill!.id,
      ANSWER,
      grade({ evidence: ["a quote that is not in the answer"] }),
    );
    expect(result.attempt).toMatchObject({
      status: "not_assessed",
      score: null,
      evidence: [],
    });
    const [row] =
      await h.sql`select step, due_day::text as due, last_status from prepkit_drills where id = ${drill!.id}`;
    expect(row).toMatchObject({
      step: 0,
      due: tomorrow(),
      last_status: "not_assessed",
    });
  });

  it("returns a low score to the one-day interval", async () => {
    await reported(MEMBERS.first);
    const [drill] =
      await h.sql`select id from prepkit_drills where user_id = ${MEMBERS.first}`;
    await answer(
      MEMBERS.first,
      drill!.id,
      ANSWER,
      grade({ score: 2, evidence: ["stale prices"] }),
    );
    const [row] =
      await h.sql`select step, due_day::text as due from prepkit_drills where id = ${drill!.id}`;
    expect(row).toMatchObject({ step: 1, due: tomorrow() });
  });

  it("refuses a grade before the answer was accepted", async () => {
    await reported(MEMBERS.first);
    const [drill] =
      await h.sql`select id from prepkit_drills where user_id = ${MEMBERS.first}`;
    const { sessionId } = await caller(MEMBERS.first).start({
      drillId: drill!.id,
      requestId: randomUUID(),
      model: "recorded/text",
    });
    await expect(
      caller(MEMBERS.first).submit({
        sessionId,
        grade: grade(),
        promptVersion: "drill-grade@1",
      }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    // Starting again resumes the same session.
    await expect(
      caller(MEMBERS.first).start({
        drillId: drill!.id,
        requestId: randomUUID(),
        model: "recorded/text",
      }),
    ).resolves.toMatchObject({ sessionId });
  });
});

describe.sequential("ownership (W.9)", () => {
  it("lets a member complete every due drill and see the schedule", async () => {
    await reported(MEMBERS.first);
    await reported(MEMBERS.first);
    const drills =
      await h.sql`select id from prepkit_drills where user_id = ${MEMBERS.first} order by created_at`;
    expect(drills).toHaveLength(2);
    await answer(MEMBERS.first, drills[0]!.id);
    await answer(MEMBERS.first, drills[1]!.id);
    const overview = await caller(MEMBERS.first).overview();
    expect(overview.all).toHaveLength(2);
    expect(overview.upcoming).toHaveLength(2);
  });

  it("answers NOT_FOUND for another member's drill", async () => {
    await reported(MEMBERS.first);
    const [drill] =
      await h.sql`select id from prepkit_drills where user_id = ${MEMBERS.first}`;
    const other = caller(MEMBERS.other);
    await expect(other.read({ drillId: drill!.id })).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    await expect(
      other.start({
        drillId: drill!.id,
        requestId: randomUUID(),
        model: "recorded/text",
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(other.delete({ drillId: drill!.id })).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    const { sessionId } = await caller(MEMBERS.first).start({
      drillId: drill!.id,
      requestId: randomUUID(),
      model: "recorded/text",
    });
    await expect(
      other.submit({
        sessionId,
        grade: grade(),
        promptVersion: "drill-grade@1",
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("keeps a member's drills readable, exportable and deletable", async () => {
    await reported(MEMBERS.first);
    const [drill] =
      await h.sql`select id from prepkit_drills where user_id = ${MEMBERS.first}`;
    await answer(MEMBERS.first, drill!.id);
    const read = await caller(MEMBERS.first).read({ drillId: drill!.id });
    expect(read.attempts).toHaveLength(1);
    expect(read.attempts[0]?.answer).toBe(ANSWER);
    const exported = await exportAccountData(
      h.db as never,
      MEMBERS.first,
      randomUUID(),
    );
    expect(exported.drills).toHaveLength(1);
    expect(exported.drillAttempts[0]).toMatchObject({
      answer: ANSWER,
      status: "assessed",
    });
    await caller(MEMBERS.first).delete({ drillId: drill!.id });
    expect(
      await h.sql`select id from prepkit_drill_attempts where user_id = ${MEMBERS.first}`,
    ).toHaveLength(0);
    expect(
      await h.sql`select id from prepkit_rubric_scores where user_id = ${MEMBERS.first} and kind = 'drill'`,
    ).toHaveLength(0);
  });
});

describe.sequential("deletion cascades (V.4)", () => {
  it("removes drills, attempts, drill sessions and their history with the source session", async () => {
    const { sessionId } = await reported(MEMBERS.first);
    const [drill] =
      await h.sql`select id from prepkit_drills where user_id = ${MEMBERS.first}`;
    const { sessionId: drillSession } = await answer(MEMBERS.first, drill!.id);
    await deleteInterview(MEMBERS.first, sessionId, db());
    for (const table of ["prepkit_drills", "prepkit_drill_attempts"])
      expect(
        await h.sql`select id from ${h.sql(table)} where user_id = ${MEMBERS.first}`,
      ).toHaveLength(0);
    expect(
      await h.sql`select id from prepkit_interview_sessions where id = ${drillSession}`,
    ).toHaveLength(0);
    expect(
      await h.sql`select id from prepkit_rubric_scores where user_id = ${MEMBERS.first}`,
    ).toHaveLength(0);
  });
});

describe.sequential("topic drills (W.9)", () => {
  async function bank(count: number) {
    await h.sql`insert into prepkit_topics (id, slug, name_key) values ('rag','rag','t.rag') on conflict do nothing`;
    await h.sql`insert into prepkit_difficulty_levels (id, slug, name_key) values ('easy','easy','d.easy') on conflict do nothing`;
    const ids: string[] = [];
    for (let i = 0; i < count; i++) {
      const id = randomUUID();
      ids.push(id);
      const copy = {
        title: `RAG question ${i}`,
        prompt: `A RAG answer is wrong although document ${i} exists. How do you debug it?`,
        hints: [],
        goodAnswerOutline: [],
        pitfalls: [],
        followUps: [],
      };
      await h.sql`insert into prepkit_original_questions (id, slug, kind, topic_id, difficulty, copies, content_hash, status, reviewed_at)
        values (${id}, ${`p67d-${id}`}, 'concept', 'rag', 'easy', ${JSON.stringify({ en: copy })}::jsonb, ${"b".repeat(64)}, 'approved', now())`;
    }
    return ids;
  }

  it("adds up to five from one AI-engineering topic", async () => {
    const ids = await bank(6);
    try {
      await expect(
        caller(MEMBERS.first).addTopic({
          topicId: "databases",
          language: "en",
        }),
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
      expect(
        await caller(MEMBERS.first).addTopic({
          topicId: "rag",
          language: "de",
        }),
      ).toEqual({ added: 5 });
      expect(
        await caller(MEMBERS.first).addTopic({
          topicId: "rag",
          language: "en",
        }),
      ).toEqual({ added: 1 });
      expect(
        await caller(MEMBERS.first).addTopic({
          topicId: "rag",
          language: "en",
        }),
      ).toEqual({ added: 0 });
      const rows =
        await h.sql`select origin, source_session_id, dimension, language, mode from prepkit_drills where user_id = ${MEMBERS.first} order by created_at limit 1`;
      // No German copy: the English text is used and the drill says so.
      expect(rows[0]).toMatchObject({
        origin: "topic",
        source_session_id: null,
        dimension: "correctness",
        language: "en",
        mode: "genai",
      });
      const topics = await caller(MEMBERS.first).topics();
      expect(topics).toContainEqual({ topicId: "rag", questions: 6 });
    } finally {
      await h.sql`delete from prepkit_original_questions where id in ${h.sql(ids)}`;
    }
  });
});

describe.sequential("topic drills grade the question's dimension (A.3)", () => {
  it("uses the main rubric dimension a question names", async () => {
    await h.sql`insert into prepkit_topics (id, slug, name_key) values ('llm','llm','t.llm') on conflict do nothing`;
    await h.sql`insert into prepkit_difficulty_levels (id, slug, name_key) values ('easy','easy','d.easy') on conflict do nothing`;
    const id = randomUUID();
    const copy = {
      title: "Cost of a chat feature",
      prompt:
        "Estimate the monthly model cost of a chat feature and say what you would cut first.",
      hints: [],
      goodAnswerOutline: [],
      pitfalls: [],
      followUps: [],
    };
    await h.sql`insert into prepkit_original_questions (id, slug, kind, topic_id, difficulty, copies, content_hash, status, reviewed_at, rubric_dimensions)
      values (${id}, ${`p67dim-${id}`}, 'concept', 'llm', 'easy', ${JSON.stringify({ en: copy })}::jsonb, ${"d".repeat(64)}, 'approved', now(), ${JSON.stringify(["cost_latency", "tradeoffs"])}::jsonb)`;
    try {
      expect(
        await caller(MEMBERS.first).addTopic({
          topicId: "llm",
          language: "en",
        }),
      ).toEqual({ added: 1 });
      const [row] =
        await h.sql`select dimension from prepkit_drills where user_id = ${MEMBERS.first} and question_ref = ${`original:${id}`}`;
      expect(row?.dimension).toBe("cost_latency");
    } finally {
      await h.sql`delete from prepkit_original_questions where id = ${id}`;
    }
  });
});

describe.sequential("drill reminders (W.7)", () => {
  // A Wednesday and a Tuesday after every drill made today is due.
  const WEDNESDAY = new Date("2027-01-06T08:00:00.000Z");
  const TUESDAY = new Date("2027-01-05T08:00:00.000Z");
  const optIn = (userId: string, setting: "daily" | "three_weekly") =>
    h.sql`insert into prepkit_member_preferences (user_id, drill_reminders, drill_reminders_consent_at, locale)
      values (${userId}, ${setting}, now(), 'en')
      on conflict (user_id) do update set drill_reminders = excluded.drill_reminders, drill_reminders_consent_at = now()`;

  it("emails opted-in members with drills due, once a day, with counts and skill names only", async () => {
    vi.stubEnv(
      "PREPKIT_NEWSLETTER_SECRET",
      "synthetic-notification-secret-32-chars",
    );
    __resetEmailOutbox();
    await reported(MEMBERS.first);
    await reported(MEMBERS.other);
    await optIn(MEMBERS.first, "daily");
    const dry = await runNotifications(db(), [drillReminderSource], {
      send: false,
      now: WEDNESDAY,
    });
    // The other member has a drill due but did not opt in.
    expect(dry).toMatchObject({ due: 1, sent: 0 });
    expect(__getEmailOutbox()).toHaveLength(0);
    const run = await runNotifications(db(), [drillReminderSource], {
      send: true,
      now: WEDNESDAY,
    });
    expect(run).toMatchObject({ due: 1, sent: 1 });
    const again = await runNotifications(db(), [drillReminderSource], {
      send: true,
      now: WEDNESDAY,
    });
    expect(again).toMatchObject({ sent: 0, skipped: 1 });
    const [mail] = __getEmailOutbox();
    expect(mail?.subject).toBe("1 drill is due today");
    expect(mail?.text).toContain("Trade-off reasoning");
    for (const body of [mail?.text ?? "", mail?.html ?? ""]) {
      expect(body).not.toContain("flash sale");
      expect(body).not.toContain("not sure about invalidation");
    }
    expect(mail?.html).not.toMatch(/<img/i);
    expect(mail?.headers?.["List-Unsubscribe-Post"]).toBe(
      "List-Unsubscribe=One-Click",
    );
  });

  it("sends the three-times-a-week setting only on Monday, Wednesday and Friday", async () => {
    await reported(MEMBERS.first);
    await optIn(MEMBERS.first, "three_weekly");
    expect(
      await runNotifications(db(), [drillReminderSource], {
        send: false,
        now: TUESDAY,
      }),
    ).toMatchObject({ due: 0 });
    expect(
      await runNotifications(db(), [drillReminderSource], {
        send: false,
        now: WEDNESDAY,
      }),
    ).toMatchObject({ due: 1 });
  });
});
