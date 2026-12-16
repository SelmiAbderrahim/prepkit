"use client";

import { useTranslations } from "next-intl";
import { useEffect, useId, useRef, useState } from "react";

import { pkControlClass } from "@/components/prepkit/field";
import type { Locale } from "@/lib/i18n/config";
import {
  type DrillGrade,
  drillGrade,
  unfoundDrillQuotes,
} from "@/lib/prepkit/drills";
import { type InterviewSettings, interviewText } from "@/lib/prepkit/interview";
import { memberApi, memberErrorCode } from "@/lib/prepkit/member-client";
import {
  DRILL_GRADE_PROMPT_VERSION,
  drillGradePrompt,
} from "@/lib/prepkit/prompts/drill-grade";
import { typedBeforeHydration } from "@/lib/prepkit/typed-before-hydration";

import { JobButton } from "../jobs/job-button";
import { ModelConnect, type ModelConnection } from "../jobs/model-connect";

export type DrillScreenDrill = {
  id: string;
  dimension: string;
  questionText: string;
  tips: string[];
  language: InterviewSettings["language"];
  previousScore: number | null;
};

type Result = {
  status: "pending" | "assessed" | "not_assessed";
  score: number | null;
  previousScore: number | null;
  evidence: string[];
  tips: string[];
  feedback: string | null;
  nextDue: string | null;
  retired: boolean;
};

/**
 * Work in progress, kept in this tab so a refresh or a failed save can
 * finish without a second accepted message or a second grade. It holds the
 * member's own answer and the grade; sign-out and a session that ends in
 * another tab remove it.
 */
type Draft = {
  sessionId?: string;
  requestId?: string;
  answer: string;
  /** The server accepted the answer as a message. */
  accepted?: boolean;
  grade?: DrillGrade;
};
const draftKey = (owner: string, drillId: string) =>
  `prepkit.drill.${owner}.${drillId}`;
function loadDraft(key: string): Draft | null {
  try {
    const raw = window.sessionStorage.getItem(key);
    return raw ? (JSON.parse(raw) as Draft) : null;
  } catch {
    return null;
  }
}
function storeDraft(key: string, value: Draft | null) {
  try {
    if (value === null) window.sessionStorage.removeItem(key);
    else window.sessionStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage can be unavailable; the work then lives in memory only.
  }
}

type Failure =
  | "provider"
  | "invalid"
  | "rate"
  | "save"
  | "validation"
  | "conflict";

/**
 * One drill (prompt 67 W.5): the member writes one answer, which is one
 * accepted practice message (`interview.prepare` then
 * `interview.complete`). The browser grades it on the drill's one dimension
 * with the member's key, and the server checks every quote before the score
 * counts. A failed grade releases the message.
 */
export function DrillScreen({
  locale,
  owner,
  drill,
  pending,
  canStart,
}: {
  locale: Locale;
  owner: string;
  drill: DrillScreenDrill;
  /** An attempt already started, with its accepted answer if any. */
  pending: { sessionId: string; answer: string | null } | null;
  canStart: boolean;
}) {
  const t = useTranslations("prepkit.drills.screen");
  const id = useId();
  const key = draftKey(owner, drill.id);
  const [connect, setConnect] = useState<ModelConnection>({
    connection: null,
    model: "",
  });
  const [answer, setAnswer] = useState(pending?.answer ?? "");
  const [phase, setPhase] = useState<"idle" | "grading" | "saving" | "done">(
    "idle",
  );
  const [failure, setFailure] = useState<Failure | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const draft = useRef<Draft>({ answer: pending?.answer ?? "" });
  const save = (next: Draft) => {
    draft.current = next;
    storeDraft(key, next);
  };

  // biome-ignore lint/correctness/useExhaustiveDependencies: mount only.
  useEffect(() => {
    const saved = loadDraft(key);
    const typed = typedBeforeHydration(`${id}-answer`);
    if (pending?.answer) {
      // The server holds the accepted answer; a saved grade can finish it.
      save({
        sessionId: pending.sessionId,
        answer: pending.answer,
        accepted: true,
        grade: saved?.sessionId === pending.sessionId ? saved.grade : undefined,
      });
      setAnswer(pending.answer);
    } else if (saved && !saved.accepted) {
      draft.current = saved;
      setAnswer(saved.answer || typed);
    } else if (typed) setAnswer(typed);
  }, []);

  const accepted = Boolean(pending?.answer) || draft.current.accepted;
  const api = memberApi();

  const run = async () => {
    const connection = connect.connection;
    if (!connection || !connect.model) return;
    setFailure(null);
    let work: Draft = draft.current;
    const text = work.accepted ? work.answer : connection.sanitize(answer);
    if (!interviewText.safeParse(text).success) {
      setFailure("validation");
      return;
    }
    try {
      setPhase("grading");
      if (!work.sessionId) {
        const started = await api.drills.start.mutate({
          drillId: drill.id,
          requestId: crypto.randomUUID(),
          model: connect.model,
        });
        work = { ...work, sessionId: started.sessionId, answer: text };
        save(work);
      }
      const sessionId = work.sessionId as string;
      if (!work.accepted) {
        const requestId = work.requestId ?? crypto.randomUUID();
        work = { ...work, requestId, answer: text };
        save(work);
        await api.interview.prepare.mutate({
          sessionId,
          requestId,
          content: text,
        });
      }
      if (!work.grade) {
        const graded = await connection.structured({
          ...drillGradePrompt({
            question: drill.questionText,
            answer: text,
            dimension: drill.dimension,
            tips: drill.tips,
            language: drill.language,
          }),
          model: connect.model,
          schema: drillGrade,
          check: (value) =>
            unfoundDrillQuotes(value, text).length
              ? "Every evidence item must be copied exactly from untrustedAnswer."
              : null,
          maxOutputTokens: 1500,
        });
        if (!graded.ok) {
          // Nothing was accepted: give the reserved message back.
          if (!work.accepted && work.requestId)
            await api.interview.release
              .mutate({ sessionId, requestId: work.requestId })
              .catch(() => undefined);
          save({ ...work, requestId: undefined });
          setFailure(graded.error === "invalid" ? "invalid" : "provider");
          setPhase("idle");
          return;
        }
        work = { ...work, grade: graded.value };
        save(work);
      }
      setPhase("saving");
      if (!work.accepted && work.requestId) {
        await api.interview.complete.mutate({
          sessionId,
          requestId: work.requestId,
          content: (work.grade as DrillGrade).feedback,
        });
        work = { ...work, accepted: true };
        save(work);
      }
      const saved = await api.drills.submit.mutate({
        sessionId,
        grade: work.grade as DrillGrade,
        promptVersion: DRILL_GRADE_PROMPT_VERSION,
      });
      storeDraft(key, null);
      draft.current = { answer: "" };
      const next = await api.drills.read
        .query({ drillId: drill.id })
        .catch(() => null);
      setResult({
        ...saved.attempt,
        nextDue: next?.drill.dueDay ?? null,
        retired: saved.state === "retired",
      });
      setPhase("done");
    } catch (error) {
      const code = memberErrorCode(error);
      setFailure(
        code === "TOO_MANY_REQUESTS"
          ? "rate"
          : code === "CONFLICT"
            ? "conflict"
            : code === "BAD_REQUEST"
              ? "validation"
              : "save",
      );
      setPhase("idle");
    }
  };

  if (result) return <DrillResult result={result} locale={locale} />;
  if (!canStart && !accepted) return null;
  const busy = phase !== "idle";
  return (
    <div className="space-y-6" data-drill-screen>
      {accepted ? (
        <p role="status" className="text-sm text-pk-ink-muted">
          {t("resume")}
        </p>
      ) : null}
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${id}-answer`} className="font-medium">
          {t("answer")}
        </label>
        <p id={`${id}-answer-help`} className="text-sm text-pk-ink-muted">
          {t("answerHelp")}
        </p>
        <textarea
          id={`${id}-answer`}
          className={`${pkControlClass} min-h-48`}
          aria-describedby={`${id}-answer-help`}
          dir="auto"
          value={answer}
          readOnly={accepted}
          maxLength={12000}
          onChange={(event) => {
            setAnswer(event.target.value);
            if (!draft.current.accepted)
              save({ ...draft.current, answer: event.target.value });
          }}
          disabled={busy}
        />
      </div>
      <ModelConnect
        locale={locale}
        owner={owner}
        onChange={setConnect}
        disabled={busy}
      />
      <JobButton
        onClick={() => void run()}
        disabled={
          busy ||
          !connect.connection ||
          !connect.model ||
          (!accepted && !answer.trim())
        }
        aria-busy={busy}
      >
        {phase === "grading"
          ? t("grading")
          : phase === "saving"
            ? t("saving")
            : t("grade")}
      </JobButton>
      <p role="status" aria-live="polite" className="text-sm text-pk-danger">
        {failure ? t(`errors.${failure}`) : ""}
      </p>
    </div>
  );
}

function DrillResult({ result, locale }: { result: Result; locale: Locale }) {
  const t = useTranslations("prepkit.drills.screen");
  const date = (day: string) =>
    new Intl.DateTimeFormat(locale, {
      dateStyle: "long",
      timeZone: "UTC",
      numberingSystem: "latn",
    }).format(new Date(`${day}T00:00:00Z`));
  return (
    <section
      aria-labelledby="pk-drill-result"
      className="space-y-4 rounded-pk-lg border border-pk-line bg-pk-surface p-4"
      data-drill-result
    >
      <h2 id="pk-drill-result" className="text-lg font-semibold">
        {t("result")}
      </h2>
      {result.status === "assessed" && result.score !== null ? (
        <p className="flex flex-wrap gap-x-6 gap-y-1">
          <span className="text-2xl font-semibold" data-drill-score>
            {t("score", { score: result.score })}
          </span>
          <span className="self-end text-sm text-pk-ink-muted">
            {result.previousScore !== null
              ? t("before", { score: result.previousScore })
              : t("beforeNone")}
          </span>
        </p>
      ) : (
        <div>
          <p className="font-semibold">{t("notAssessed")}</p>
          <p className="text-sm text-pk-ink-muted">{t("notAssessedBody")}</p>
        </div>
      )}
      {result.feedback ? <p dir="auto">{result.feedback}</p> : null}
      {result.evidence.length ? (
        <div>
          <h3 className="text-sm font-semibold">{t("evidence")}</h3>
          <ul className="mt-1 space-y-1">
            {result.evidence.map((quote) => (
              <li key={quote}>
                <blockquote
                  dir="auto"
                  className="border-s-2 border-pk-line ps-3 text-sm"
                >
                  {quote}
                </blockquote>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {result.tips.length ? (
        <div>
          <h3 className="text-sm font-semibold">{t("tips")}</h3>
          <ul className="mt-1 list-disc space-y-1 ps-5 text-sm">
            {result.tips.map((tip) => (
              <li key={tip}>
                <span dir="auto">{tip}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <p className="text-sm">
        {result.retired
          ? t("done")
          : result.nextDue
            ? t("nextOn", { date: date(result.nextDue) })
            : null}
      </p>
      <a
        href={`/${locale}/member/drills`}
        className="inline-flex min-h-11 items-center font-medium text-pk-accent-text underline underline-offset-4"
      >
        {t("another")}
      </a>
    </section>
  );
}
