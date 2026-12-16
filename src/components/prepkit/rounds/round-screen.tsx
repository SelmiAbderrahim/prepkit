"use client";

import { useTranslations } from "next-intl";
import { useEffect, useId, useMemo, useState } from "react";

import { pkControlClass } from "@/components/prepkit/field";
import type { Locale } from "@/lib/i18n/config";
import type { InterviewTranscriptTurn } from "@/lib/prepkit/interview";
import { memberApi, memberErrorCode } from "@/lib/prepkit/member-client";
import {
  ROUND_DIRECT_PROMPT_VERSION,
  ROUND_REVIEW_PROMPT_VERSION,
  directReportPrompt,
  reviewJudgePrompt,
} from "@/lib/prepkit/prompts/ai-round";
import {
  FINDINGS_MAX,
  type ScenarioFinding,
  directGrade,
  pairFindings,
  reviewGrade,
} from "@/lib/prepkit/scenarios";

import { JobButton as Button } from "../jobs/job-button";
import { ModelConnect, type ModelConnection } from "../jobs/model-connect";
import { ReportFoot } from "../member/report-foot";

type Context = Awaited<
  ReturnType<ReturnType<typeof memberApi>["rounds"]["context"]["query"]>
>;
type Failure =
  | "provider"
  | "invalid"
  | "rate"
  | "save"
  | "validation"
  | "conflict";
const attemptKey = (owner: string, slug: string) =>
  `prepkit.round.${owner}.${slug}`;
const LANGUAGES = ["en", "es", "fr", "de", "ar", "ru", "zh", "ja"] as const;
/** The page language, for feedback written by the grader. */
const uiLanguage = (): (typeof LANGUAGES)[number] => {
  const lang = document.documentElement.lang.slice(0, 2);
  return (LANGUAGES as readonly string[]).includes(lang)
    ? (lang as (typeof LANGUAGES)[number])
    : "en";
};

/**
 * One AI-allowed round (prompt 67 R.6, R.7, R.9). Review: read-only code
 * with line numbers and a findings pane (tabs on narrow screens); selecting
 * lines starts a finding and line numbers can be typed. Findings are stored
 * and locked before the answer key arrives; the explanation judgement is one
 * structured call with the member's key. Direct-and-verify: the member
 * directs a simulated assistant through the practice ledger.
 */
export function RoundScreen({
  locale,
  owner,
  slug,
  drills = false,
}: {
  locale: Locale;
  owner: string;
  slug: string;
  /** Prompt 67 M.1: the report foot with the member's drills. */
  drills?: boolean;
}) {
  const t = useTranslations("prepkit.rounds.screen");
  const [connect, setConnect] = useState<ModelConnection>({
    connection: null,
    model: "",
  });
  const [context, setContext] = useState<Context | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);
  const api = memberApi();

  const load = async (attemptId: string) => {
    const next = await api.rounds.context.query({
      attemptId,
      language: locale,
    });
    setContext(next);
    return next;
  };

  // biome-ignore lint/correctness/useExhaustiveDependencies: mount only.
  useEffect(() => {
    const saved = window.sessionStorage.getItem(attemptKey(owner, slug));
    if (saved)
      void load(saved).catch(() =>
        window.sessionStorage.removeItem(attemptKey(owner, slug)),
      );
  }, []);

  const fail = (error: unknown) => {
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
  };

  const start = async () => {
    if (!connect.model) return;
    setBusy(true);
    setFailure(null);
    try {
      const { attemptId } = await api.rounds.start.mutate({
        slug,
        requestId: crypto.randomUUID(),
        model: connect.model,
        language: locale,
      });
      window.sessionStorage.setItem(attemptKey(owner, slug), attemptId);
      await load(attemptId);
    } catch (error) {
      fail(error);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6" data-round-screen>
      <ModelConnect
        locale={locale}
        owner={owner}
        onChange={setConnect}
        disabled={busy}
      />
      {!context ? (
        <Button
          onClick={() => void start()}
          disabled={busy || !connect.model}
          aria-busy={busy}
        >
          {t("start")}
        </Button>
      ) : context.report ? (
        <RoundReport context={context} locale={locale} drills={drills} />
      ) : context.mode === "review" ? (
        <ReviewRound
          context={context}
          connect={connect}
          onDone={async () => {
            await load(context.attemptId);
          }}
          onFailure={setFailure}
          fail={fail}
        />
      ) : (
        <DirectRound
          context={context}
          connect={connect}
          onDone={async () => {
            await load(context.attemptId);
          }}
          onFailure={setFailure}
          fail={fail}
        />
      )}
      <p role="status" aria-live="polite" className="text-sm text-pk-danger">
        {failure ? t(`errors.${failure}`) : ""}
      </p>
    </div>
  );
}

function CodeView({
  code,
  selected,
  onLine,
}: {
  code: string;
  selected: [number, number] | null;
  onLine?: (line: number) => void;
}) {
  const t = useTranslations("prepkit.rounds.screen");
  const lines = code.split("\n");
  return (
    <figure className="min-w-0" data-round-code>
      <figcaption className="sr-only">{t("codeLabel")}</figcaption>
      {/* Code is LTR in every locale and is rendered as text, never run. */}
      <ol
        dir="ltr"
        lang="en"
        translate="no"
        // Without line buttons, the scrolling list itself takes focus so a
        // keyboard user can scroll the code.
        tabIndex={onLine ? undefined : 0}
        aria-label={onLine ? undefined : t("codeLabel")}
        className="max-h-[32rem] overflow-auto rounded-pk-lg border focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pk-focus border-pk-line bg-pk-sunken py-2 font-mono text-xs sm:text-sm"
      >
        {lines.map((line, index) => {
          const number = index + 1;
          const inRange =
            selected && number >= selected[0] && number <= selected[1];
          return (
            <li
              // biome-ignore lint/suspicious/noArrayIndexKey: lines are positional.
              key={index}
              className={`flex ${inRange ? "bg-pk-accent-soft" : ""}`}
              data-line={number}
            >
              {onLine ? (
                <button
                  type="button"
                  className="min-h-6 w-12 shrink-0 select-none pe-3 text-end text-pk-ink-muted hover:text-pk-ink"
                  aria-label={t("selectLine", { line: number })}
                  onClick={() => onLine(number)}
                >
                  {number}
                </button>
              ) : (
                <span className="w-12 shrink-0 select-none pe-3 text-end text-pk-ink-muted">
                  {number}
                </span>
              )}
              <code className="whitespace-pre pe-3">{line || " "}</code>
            </li>
          );
        })}
      </ol>
    </figure>
  );
}

type DraftFinding = {
  id: string;
  start: string;
  end: string;
  what: string;
  why: string;
  fix: string;
};

function ReviewRound({
  context,
  connect,
  onDone,
  onFailure,
  fail,
}: {
  context: Context;
  connect: ModelConnection;
  onDone: () => Promise<void>;
  onFailure: (value: Failure | null) => void;
  fail: (error: unknown) => void;
}) {
  const t = useTranslations("prepkit.rounds.screen");
  const id = useId();
  const lineCount = context.code.split("\n").length;
  const [tab, setTab] = useState<"code" | "findings">("code");
  const [anchor, setAnchor] = useState<number | null>(null);
  const [selected, setSelected] = useState<[number, number] | null>(null);
  const [findings, setFindings] = useState<DraftFinding[]>(
    (context.findings?.findings ?? []).map((finding) => ({
      id: finding.id,
      start: String(finding.lines[0]),
      end: String(finding.lines[1]),
      what: finding.what,
      why: finding.why,
      fix: finding.fix,
    })),
  );
  const [plan, setPlan] = useState(context.findings?.plan ?? "");
  const [busy, setBusy] = useState(false);
  const locked = Boolean(context.findingsAt);

  const onLine = (line: number) => {
    if (locked) return;
    if (anchor === null) {
      setAnchor(line);
      setSelected([line, line]);
    } else {
      setSelected([Math.min(anchor, line), Math.max(anchor, line)]);
      setAnchor(null);
    }
  };
  const addFinding = (range: [number, number] | null) => {
    if (findings.length >= FINDINGS_MAX) return;
    const next = `f${findings.length + 1}`;
    setFindings([
      ...findings,
      {
        id: next,
        start: String(range?.[0] ?? ""),
        end: String(range?.[1] ?? ""),
        what: "",
        why: "",
        fix: "",
      },
    ]);
    setTab("findings");
    setSelected(null);
    setAnchor(null);
  };
  const parsed = useMemo(
    () =>
      findings.map((finding) => ({
        id: finding.id,
        lines: [Number(finding.start), Number(finding.end)] as [number, number],
        what: finding.what.trim(),
        why: finding.why.trim(),
        fix: finding.fix.trim(),
      })),
    [findings],
  );
  const valid =
    plan.trim().length > 0 &&
    parsed.every(
      (finding) =>
        Number.isInteger(finding.lines[0]) &&
        Number.isInteger(finding.lines[1]) &&
        finding.lines[0] >= 1 &&
        finding.lines[1] >= finding.lines[0] &&
        finding.lines[1] <= lineCount &&
        finding.what &&
        finding.why &&
        finding.fix,
    );

  const submit = async () => {
    const connection = connect.connection;
    if (!connection || !connect.model) return;
    setBusy(true);
    onFailure(null);
    const api = memberApi();
    let requestId: string | null = null;
    try {
      const stored = await api.rounds.submitFindings.mutate({
        attemptId: context.attemptId,
        language: uiLanguage(),
        findings: { findings: parsed as ScenarioFinding[], plan: plan.trim() },
      });
      requestId = crypto.randomUUID();
      await api.interview.prepare.mutate({
        sessionId: context.sessionId,
        requestId,
        content: stored.memberText,
      });
      const graded = await connection.structured({
        ...reviewJudgePrompt({
          brief: context.brief,
          code: context.code,
          defects: stored.answerKey.defects.map((defect) => ({
            id: defect.id,
            lines: defect.lines as [number, number],
            type: defect.type,
            why: defect.why,
            fixes: defect.fixes,
          })),
          pairs: stored.pairing.pairs,
          findings: parsed as ScenarioFinding[],
          plan: plan.trim(),
          language: uiLanguage(),
        }),
        model: connect.model,
        schema: reviewGrade,
        check: (value) => {
          const want = stored.pairing.pairs
            .map((p) => `${p.defectId}:${p.findingId}`)
            .sort();
          const got = value.pairs
            .map((p) => `${p.defectId}:${p.findingId}`)
            .sort();
          return JSON.stringify(want) === JSON.stringify(got)
            ? null
            : "Return exactly the given pairs.";
        },
        maxOutputTokens: 3000,
      });
      if (!graded.ok) {
        await api.interview.release
          .mutate({ sessionId: context.sessionId, requestId })
          .catch(() => undefined);
        onFailure(graded.error === "invalid" ? "invalid" : "provider");
        await onDone();
        return;
      }
      await api.interview.complete.mutate({
        sessionId: context.sessionId,
        requestId,
        content: `Graded ${graded.value.pairs.length} matched findings.`,
      });
      await api.rounds.grade.mutate({
        attemptId: context.attemptId,
        grade: graded.value,
        promptVersion: ROUND_REVIEW_PROMPT_VERSION,
      });
      await onDone();
    } catch (error) {
      fail(error);
    } finally {
      setBusy(false);
    }
  };

  const pairing = context.pairing ?? (locked ? pairFindings(parsed, []) : null);
  return (
    <div className="space-y-4" data-round-review>
      <section aria-labelledby={`${id}-brief`} className="space-y-2">
        <h2 id={`${id}-brief`} className="text-base font-semibold">
          {t("task")}
        </h2>
        <p className="whitespace-pre-wrap" dir="auto">
          {context.brief}
        </p>
      </section>
      <div
        role="tablist"
        aria-label={t("panes")}
        className="flex gap-2 md:hidden"
      >
        {(["code", "findings"] as const).map((name) => (
          <button
            key={name}
            type="button"
            role="tab"
            aria-selected={tab === name}
            aria-controls={`${id}-${name}`}
            className={`min-h-11 rounded-pk border px-3 text-sm ${tab === name ? "border-pk-accent bg-pk-accent-soft" : "border-pk-line"}`}
            onClick={() => setTab(name)}
          >
            {t(`tabs.${name}`)}
          </button>
        ))}
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <div
          id={`${id}-code`}
          className={`${tab === "code" ? "" : "hidden"} min-w-0 space-y-2 md:block`}
        >
          <p className="text-sm text-pk-ink-muted">{t("codeIntro")}</p>
          <CodeView
            code={context.code}
            selected={selected}
            onLine={locked ? undefined : onLine}
          />
          {!locked && selected ? (
            <Button variant="secondary" onClick={() => addFinding(selected)}>
              {t("addFor", { start: selected[0], end: selected[1] })}
            </Button>
          ) : null}
        </div>
        <div
          id={`${id}-findings`}
          className={`${tab === "findings" ? "" : "hidden"} min-w-0 space-y-4 md:block`}
        >
          <h2 className="text-base font-semibold">
            {t("findings", { count: findings.length })}
          </h2>
          <ol className="space-y-4">
            {findings.map((finding, index) => (
              <li
                key={finding.id}
                className="space-y-2 rounded-pk border border-pk-line p-3"
                data-finding={finding.id}
              >
                <fieldset disabled={locked} className="space-y-2">
                  <legend className="text-sm font-medium">
                    {t("finding", { n: index + 1 })}
                  </legend>
                  <div className="flex flex-wrap gap-3">
                    {(["start", "end"] as const).map((field) => (
                      <label
                        key={field}
                        className="flex flex-col gap-1 text-sm"
                      >
                        {t(`line.${field}`)}
                        <input
                          type="number"
                          inputMode="numeric"
                          min={1}
                          max={lineCount}
                          className={`${pkControlClass} w-24`}
                          value={finding[field]}
                          onChange={(event) =>
                            setFindings(
                              findings.map((item) =>
                                item.id === finding.id
                                  ? { ...item, [field]: event.target.value }
                                  : item,
                              ),
                            )
                          }
                        />
                      </label>
                    ))}
                  </div>
                  {(["what", "why", "fix"] as const).map((field) => (
                    <label key={field} className="flex flex-col gap-1 text-sm">
                      {t(`fields.${field}`)}
                      <textarea
                        className={`${pkControlClass} min-h-16`}
                        maxLength={400}
                        dir="auto"
                        value={finding[field]}
                        onChange={(event) =>
                          setFindings(
                            findings.map((item) =>
                              item.id === finding.id
                                ? { ...item, [field]: event.target.value }
                                : item,
                            ),
                          )
                        }
                      />
                    </label>
                  ))}
                  {!locked ? (
                    <button
                      type="button"
                      className="min-h-11 text-sm underline underline-offset-4"
                      onClick={() =>
                        setFindings(
                          findings
                            .filter((item) => item.id !== finding.id)
                            .map((item, i) => ({ ...item, id: `f${i + 1}` })),
                        )
                      }
                    >
                      {t("remove")}
                    </button>
                  ) : null}
                </fieldset>
              </li>
            ))}
          </ol>
          {!locked && findings.length < FINDINGS_MAX ? (
            <Button variant="secondary" onClick={() => addFinding(null)}>
              {t("add")}
            </Button>
          ) : null}
          <label className="flex flex-col gap-1">
            <span className="font-medium">{t("plan")}</span>
            <span className="text-sm text-pk-ink-muted">{t("planHelp")}</span>
            <textarea
              className={`${pkControlClass} min-h-24`}
              maxLength={2000}
              dir="auto"
              value={plan}
              disabled={locked}
              onChange={(event) => setPlan(event.target.value)}
            />
          </label>
          <p className="text-sm text-pk-ink-muted">{t("lockNotice")}</p>
          <Button
            onClick={() => void submit()}
            disabled={busy || !valid || !connect.connection || !connect.model}
            aria-busy={busy}
          >
            {locked ? t("gradeAgain") : t("submit")}
          </Button>
          {pairing && locked ? (
            <p className="sr-only">{t("findingsLocked")}</p>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function DirectRound({
  context,
  connect,
  onDone,
  onFailure,
  fail,
}: {
  context: Context;
  connect: ModelConnection;
  onDone: () => Promise<void>;
  onFailure: (value: Failure | null) => void;
  fail: (error: unknown) => void;
}) {
  const t = useTranslations("prepkit.rounds.screen");
  const id = useId();
  const [phase, setPhase] = useState(0);
  const [messages, setMessages] = useState<InterviewTranscriptTurn[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [streaming, setStreaming] = useState("");
  const send = async () => {
    const connection = connect.connection;
    const content = draft.trim();
    if (!connection || !connect.model || !content || !context.system) return;
    setBusy(true);
    onFailure(null);
    const api = memberApi();
    const requestId = crypto.randomUUID();
    try {
      const prepared = await api.interview.prepare.mutate({
        sessionId: context.sessionId,
        requestId,
        content,
      });
      let response = "";
      try {
        response = await connection.turn({
          model: connect.model,
          system: context.system,
          transcript: prepared.transcript,
          content,
          onText: (text) => setStreaming(text),
        });
      } catch {
        await api.interview.release
          .mutate({ sessionId: context.sessionId, requestId })
          .catch(() => undefined);
        onFailure("provider");
        return;
      }
      await api.interview.complete.mutate({
        sessionId: context.sessionId,
        requestId,
        content: response,
      });
      setMessages([
        ...messages,
        { id: `${requestId}-u`, role: "user", content },
        { id: `${requestId}-a`, role: "assistant", content: response },
      ]);
      setDraft("");
      setStreaming("");
    } catch (error) {
      fail(error);
    } finally {
      setBusy(false);
    }
  };
  const finish = async () => {
    const connection = connect.connection;
    if (!connection || !connect.model) return;
    setBusy(true);
    onFailure(null);
    try {
      const graded = await connection.structured({
        ...directReportPrompt({
          brief: context.brief,
          code: context.code,
          phases: context.phases,
          transcript: messages,
          language: uiLanguage(),
        }),
        model: connect.model,
        schema: directGrade,
        maxOutputTokens: 3000,
      });
      if (!graded.ok) {
        onFailure(graded.error === "invalid" ? "invalid" : "provider");
        return;
      }
      await memberApi().rounds.grade.mutate({
        attemptId: context.attemptId,
        grade: graded.value,
        promptVersion: ROUND_DIRECT_PROMPT_VERSION,
      });
      await onDone();
    } catch (error) {
      fail(error);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-4" data-round-direct>
      <section aria-labelledby={`${id}-brief`} className="space-y-2">
        <h2 id={`${id}-brief`} className="text-base font-semibold">
          {t("task")}
        </h2>
        <p className="whitespace-pre-wrap" dir="auto">
          {context.brief}
        </p>
      </section>
      <CodeView code={context.code} selected={null} />
      <ol className="space-y-2" aria-label={t("phases")}>
        {context.phases.map((item, index) => (
          <li
            key={item.phase}
            className={`rounded-pk border p-3 text-sm ${index === phase ? "border-pk-accent" : "border-pk-line"}`}
            aria-current={index === phase ? "step" : undefined}
          >
            <span className="font-medium">{t(`phase.${item.phase}`)}</span>{" "}
            <span dir="auto">{item.goal}</span>
          </li>
        ))}
      </ol>
      <div role="log" aria-label={t("conversation")} className="space-y-3">
        {messages.map((message) => (
          <div key={message.id} className="space-y-1">
            <p className="text-xs font-semibold text-pk-ink-muted">
              {message.role === "user" ? t("you") : t("assistant")}
            </p>
            <p className="whitespace-pre-wrap text-sm" dir="auto">
              {message.content}
            </p>
          </div>
        ))}
        {streaming ? (
          <p
            className="whitespace-pre-wrap text-sm text-pk-ink-muted"
            dir="auto"
          >
            {streaming}
          </p>
        ) : null}
      </div>
      <label className="flex flex-col gap-1">
        <span className="font-medium">{t("prompt")}</span>
        <span className="text-sm text-pk-ink-muted">{t("promptHelp")}</span>
        <textarea
          className={`${pkControlClass} min-h-24`}
          dir="auto"
          maxLength={4000}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          disabled={busy}
        />
      </label>
      <div className="flex flex-wrap gap-2">
        <Button
          onClick={() => void send()}
          disabled={busy || !draft.trim() || !connect.connection}
          aria-busy={busy}
        >
          {t("send")}
        </Button>
        {phase < context.phases.length - 1 ? (
          <Button
            variant="secondary"
            onClick={() => setPhase(phase + 1)}
            disabled={busy}
          >
            {t("nextPhase")}
          </Button>
        ) : null}
        <Button
          variant="secondary"
          onClick={() => void finish()}
          disabled={busy || messages.length === 0 || !connect.connection}
        >
          {t("finish")}
        </Button>
      </div>
    </div>
  );
}

function RoundReport({
  context,
  locale,
  drills,
}: {
  context: Context;
  locale: Locale;
  drills: boolean;
}) {
  const t = useTranslations("prepkit.rounds.report");
  const rubric = useTranslations("prepkit.interview.rubric");
  const report = context.report as {
    mode: "review" | "direct_verify";
    caught?: string[];
    missed?: string[];
    falseAlarms?: string[];
    dimensions: Record<
      string,
      {
        status: string;
        score: number | null;
        evidence: Array<{ excerpt: string }>;
        tips: string[];
      }
    >;
  };
  const defects = context.answerKey?.defects ?? [];
  const defect = (defectId: string) =>
    defects.find((item) => item.id === defectId);
  return (
    <section
      aria-labelledby="pk-round-report"
      className="space-y-5"
      data-round-report
    >
      <h2 id="pk-round-report" className="text-lg font-semibold">
        {t("heading")}
      </h2>
      {report.mode === "review" ? (
        <div className="grid gap-4 md:grid-cols-3">
          {(["caught", "missed", "falseAlarms"] as const).map((group) => (
            <div
              key={group}
              className="space-y-2 rounded-pk-lg border border-pk-line p-3"
              data-report-group={group}
            >
              <h3 className="font-semibold">
                {t(`${group}`, { count: report[group]?.length ?? 0 })}
              </h3>
              <ul className="space-y-2 text-sm">
                {(report[group] ?? []).map((itemId) => {
                  const item = defect(itemId);
                  return (
                    <li key={itemId}>
                      {item ? (
                        <>
                          <span className="font-medium">
                            {t("lines", {
                              start: item.lines[0],
                              end: item.lines[1],
                            })}
                          </span>{" "}
                          {t(`types.${item.type}`)}
                          <span className="block" dir="auto">
                            {item.why}
                          </span>
                          <span className="block text-pk-ink-muted" dir="auto">
                            {t("fix", { fix: item.fixes[0] ?? "" })}
                          </span>
                        </>
                      ) : (
                        <span>{t("finding", { id: itemId })}</span>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
      ) : null}
      <table className="w-full table-fixed text-start text-sm">
        <caption className="pb-2 text-start text-sm text-pk-ink-muted">
          {t("caption")}
        </caption>
        <thead>
          <tr className="border-b border-pk-line">
            <th scope="col" className="py-1 pe-3 text-start">
              {t("dimension")}
            </th>
            <th scope="col" className="py-1 pe-3 text-start">
              {t("result")}
            </th>
          </tr>
        </thead>
        <tbody>
          {Object.entries(report.dimensions).map(([key, item]) => (
            <tr key={key} className="border-b border-pk-line align-top">
              <th scope="row" className="py-2 pe-3 text-start font-medium">
                {rubric(key as never)}
              </th>
              <td className="py-2 pe-3">
                {item.status === "assessed"
                  ? t("score", { score: item.score ?? 0 })
                  : t("notAssessed")}
                {item.evidence.map((quote) => (
                  <blockquote
                    key={quote.excerpt}
                    dir="auto"
                    className="mt-1 border-s-2 border-pk-line ps-2 text-pk-ink-muted"
                  >
                    {quote.excerpt}
                  </blockquote>
                ))}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {context.answerKey ? (
        <div className="space-y-1 text-sm">
          <h3 className="font-semibold">{t("strongPlan")}</h3>
          <ul className="list-disc space-y-1 ps-5">
            {context.answerKey.verificationPlan.map((point) => (
              <li key={point}>
                <span dir="auto">{point}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <p className="text-sm text-pk-ink-muted">{t("practiceOnly")}</p>
      {drills ? (
        <ReportFoot
          locale={locale}
          dimensions={Object.entries(report.dimensions).map(([key, item]) => ({
            name: rubric(key as never),
            status: item.status,
            score: item.score,
          }))}
        />
      ) : null}
    </section>
  );
}
