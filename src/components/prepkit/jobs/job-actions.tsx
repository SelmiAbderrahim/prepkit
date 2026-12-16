"use client";

import { JobButton } from "./job-button";

import { useTranslations } from "next-intl";
import { useId, useRef, useState } from "react";

import { pkSelectClass } from "@/components/prepkit/choice";
import { ConfirmDialog } from "@/components/prepkit/confirm-dialog";
import { pkControlClass } from "@/components/prepkit/field";
import type { Locale } from "@/lib/i18n/config";
import {
  INTERVIEW_PERSONAS,
  type InterviewSettings,
} from "@/lib/prepkit/interview";
import { savePracticeWork } from "@/lib/prepkit/interview-ui";
import {
  type JobQuestionSet,
  type RoleBrief,
  gapPlan,
  jobQuestionSet,
  normalizeGapPlan,
  questionSetProblem,
  rankBankQuestions,
} from "@/lib/prepkit/jobs";
import { memberApi } from "@/lib/prepkit/member-client";
import {
  GAP_PLAN_PROMPT_VERSION,
  gapPlanPrompt,
} from "@/lib/prepkit/prompts/gap-plan";
import {
  JOB_QUESTIONS_PROMPT_VERSION,
  jobQuestionsPrompt,
} from "@/lib/prepkit/prompts/job-questions";
import { trpc } from "@/lib/trpc/client";

import { ModelCombobox } from "../interview/model-combobox";
import { ModelConnect, type ModelConnection } from "./model-connect";

function useReload() {
  return () => window.location.reload();
}

/**
 * Open one round of a job as a practice session. It needs only a model id:
 * the key is entered on the practice page.
 */
export function RoundStarter({
  locale,
  owner,
  jobId,
  title,
  modes,
}: {
  locale: Locale;
  owner: string;
  jobId: string;
  title: string;
  modes: InterviewSettings["mode"][];
}) {
  const t = useTranslations("prepkit.jobs.rounds");
  const tm = useTranslations("prepkit.interview");
  const id = useId();
  // Uncontrolled selects, read when the round starts: a choice made
  // before hydration is never reset.
  const modeRef = useRef<HTMLSelectElement>(null);
  const personaRef = useRef<HTMLSelectElement>(null);
  const [model, setModel] = useState("");
  // The round needs a model id at once, so the catalog loads on mount.
  const [wanted, setWanted] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const models = trpc.interview.models.useQuery(undefined, {
    enabled: wanted,
    retry: false,
    refetchOnWindowFocus: false,
  });
  const start = async () => {
    if (!model) return;
    const mode = (modeRef.current?.value ??
      modes[0]) as InterviewSettings["mode"];
    const persona = (personaRef.current?.value ??
      "neutral") as InterviewSettings["persona"];
    setBusy(true);
    setError(null);
    try {
      const { sessionId } = await memberApi().jobs.startRound.mutate({
        jobId,
        mode,
        persona,
        model,
        requestId: crypto.randomUUID(),
      });
      // The round opens with a first message the member can still edit.
      savePracticeWork(owner, {
        sessionId,
        draft: t("opening", { title }),
        attempt: null,
      });
      window.location.assign(
        `/${locale}/member/interviews?session=${encodeURIComponent(sessionId)}`,
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("failed"));
      setBusy(false);
    }
  };
  return (
    <div className="space-y-4" data-job-round-starter>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <label htmlFor={`${id}-mode`} className="text-sm font-medium">
            {t("mode")}
          </label>
          <select
            id={`${id}-mode`}
            className={pkSelectClass}
            ref={modeRef}
            defaultValue={modes[0]}
          >
            {modes.map((value) => (
              <option key={value} value={value}>
                {tm(`modes.${value}`)}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor={`${id}-persona`} className="text-sm font-medium">
            {t("persona")}
          </label>
          <select
            id={`${id}-persona`}
            className={pkSelectClass}
            ref={personaRef}
            defaultValue="neutral"
          >
            {INTERVIEW_PERSONAS.map((value) => (
              <option key={value} value={value}>
                {tm(`personas.${value}`)}
              </option>
            ))}
          </select>
        </div>
      </div>
      <ModelCombobox
        value={model}
        onChange={setModel}
        options={models.data?.models}
        status={
          models.isError
            ? "error"
            : models.data
              ? "ready"
              : wanted
                ? "loading"
                : "idle"
        }
        stale={models.data?.stale}
        onRequestOptions={() => setWanted(true)}
        onRetry={() => void models.refetch()}
        locale={locale}
      />
      <p className="text-sm text-pk-ink-muted">{t("keyNote")}</p>
      <JobButton
        onClick={() => void start()}
        disabled={busy || !model}
        aria-busy={busy}
      >
        {t("start")}
      </JobButton>
      {error ? (
        <p role="alert" className="text-sm text-pk-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/** Write the job's question set after it was saved without one. */
export function QuestionPlanner({
  locale,
  owner,
  jobId,
  brief,
}: {
  locale: Locale;
  owner: string;
  jobId: string;
  brief: RoleBrief;
}) {
  const t = useTranslations("prepkit.jobs.setup");
  const reload = useReload();
  const [connect, setConnect] = useState<ModelConnection>({
    connection: null,
    model: "",
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async () => {
    if (!connect.connection) return;
    setBusy(true);
    setError(null);
    const start = await memberApi()
      .jobs.start.query({ language: locale })
      .catch(() => ({ bank: [] }));
    const bank = rankBankQuestions(
      brief.requirements.map((item) => item.text).join("\n"),
      start.bank,
    );
    const ids = new Set(bank.map((item) => item.id));
    const result = await connect.connection.structured({
      ...jobQuestionsPrompt({
        brief,
        bank,
        language: locale,
        aiEngineering: false,
      }),
      model: connect.model,
      schema: jobQuestionSet,
      check: (value: JobQuestionSet) => questionSetProblem(value, brief, ids),
      maxOutputTokens: 6000,
    });
    if (!result.ok) {
      setBusy(false);
      return setError(t(`errors.${result.error}`));
    }
    try {
      await memberApi().jobs.saveQuestions.mutate({
        jobId,
        set: result.value,
        promptVersion: JOB_QUESTIONS_PROMPT_VERSION,
      });
      reload();
    } catch {
      setError(t("errors.save"));
      setBusy(false);
    }
  };
  return (
    <div className="space-y-4">
      <ModelConnect
        locale={locale}
        owner={owner}
        onChange={setConnect}
        disabled={busy}
      />
      <JobButton
        onClick={() => void run()}
        disabled={busy || !connect.connection || !connect.model}
        aria-busy={busy}
      >
        {busy ? t("status.questions") : t("questions.make")}
      </JobButton>
      <p role="status" aria-live="polite" className="text-sm text-pk-danger">
        {error}
      </p>
    </div>
  );
}

/**
 * Ask the member's model for a gap plan from the server's context.
 */
export function GapPlanner({
  locale,
  owner,
  jobId,
  hasPlan,
}: {
  locale: Locale;
  owner: string;
  jobId: string;
  hasPlan: boolean;
}) {
  const t = useTranslations("prepkit.jobs.gaps");
  const ts = useTranslations("prepkit.jobs.setup");
  const reload = useReload();
  const [connect, setConnect] = useState<ModelConnection>({
    connection: null,
    model: "",
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async () => {
    if (!connect.connection) return;
    setBusy(true);
    setError(null);
    try {
      const context = await memberApi().jobs.gapContext.query({ jobId });
      const input = {
        brief: context.brief,
        hasResume: context.hasResume,
        turns: context.turns,
        scores: context.scores,
        candidates: context.candidates,
        language: context.language,
      };
      const ids = new Set(context.candidates.map((item) => item.id));
      const result = await connect.connection.structured({
        ...gapPlanPrompt(input),
        model: connect.model,
        schema: gapPlan,
        check: (value) =>
          normalizeGapPlan(value, {
            brief: context.brief,
            hasResume: context.hasResume,
            turns: context.turns,
            candidates: ids,
          }).gaps.length === 0 && value.gaps.length > 0
            ? "No gap names a supplied requirement and candidate."
            : null,
        maxOutputTokens: 6000,
      });
      if (!result.ok) {
        setError(ts(`errors.${result.error}`));
        setBusy(false);
        return;
      }
      await memberApi().jobs.saveGapPlan.mutate({
        jobId,
        plan: result.value,
        promptVersion: GAP_PLAN_PROMPT_VERSION,
      });
      reload();
    } catch {
      setError(ts("errors.save"));
      setBusy(false);
    }
  };
  return (
    <div className="space-y-4" data-job-gap-planner>
      <p className="text-sm text-pk-ink-muted">{t("providerNotice")}</p>
      <ModelConnect
        locale={locale}
        owner={owner}
        onChange={setConnect}
        disabled={busy}
      />
      <JobButton
        onClick={() => void run()}
        disabled={busy || !connect.connection || !connect.model}
        aria-busy={busy}
      >
        {busy ? t("making") : hasPlan ? t("remake") : t("make")}
      </JobButton>
      <p role="status" aria-live="polite" className="text-sm text-pk-danger">
        {error}
      </p>
    </div>
  );
}

/** Interview date: set, change or clear. */
export function JobDateForm({
  jobId,
  value,
}: {
  jobId: string;
  value: string | null;
}) {
  const t = useTranslations("prepkit.jobs.page");
  const id = useId();
  const [state, setState] = useState<"idle" | "saving" | "error">("idle");
  const reload = useReload();
  // Uncontrolled: the value is read on submit, so a date entered before
  // hydration is kept.
  return (
    <form
      className="flex flex-wrap items-end gap-3"
      onSubmit={async (event) => {
        event.preventDefault();
        const date = String(
          new FormData(event.currentTarget).get("interviewDate") ?? "",
        );
        setState("saving");
        try {
          await memberApi().jobs.update.mutate({
            jobId,
            interviewDate: date || null,
          });
          reload();
        } catch {
          setState("error");
        }
      }}
    >
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${id}-date`} className="text-sm font-medium">
          {t("date")}
        </label>
        <input
          id={`${id}-date`}
          name="interviewDate"
          type="date"
          className={pkControlClass}
          defaultValue={value ?? ""}
        />
      </div>
      <JobButton
        type="submit"
        variant="secondary"
        disabled={state === "saving"}
      >
        {t("saveDate")}
      </JobButton>
      <p role="status" className="text-sm text-pk-danger">
        {state === "error" ? t("saveFailed") : ""}
      </p>
    </form>
  );
}

/** Download this job as JSON, or delete it (its practice sessions stay). */
export function JobDataActions({
  jobId,
  locale,
}: { jobId: string; locale: Locale }) {
  const t = useTranslations("prepkit.jobs.page");
  const download = async () => {
    const all = await memberApi().jobs.export.mutate();
    const blob = new Blob(
      [
        JSON.stringify(
          all.filter((item) => item.id === jobId),
          null,
          2,
        ),
      ],
      { type: "application/json" },
    );
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "prepkit-job.json";
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return (
    <div className="flex flex-wrap gap-3">
      <JobButton variant="secondary" onClick={() => void download()}>
        {t("export")}
      </JobButton>
      <ConfirmDialog
        trigger={<JobButton variant="ghost">{t("delete")}</JobButton>}
        title={t("deleteTitle")}
        description={t("deleteBody")}
        confirmLabel={t("deleteConfirm")}
        cancelLabel={t("cancel")}
        pendingLabel={t("deleting")}
        errorLabel={t("deleteFailed")}
        destructive
        onConfirm={async () => {
          await memberApi().jobs.delete.mutate({ jobId });
          window.location.assign(`/${locale}/member/jobs`);
          return true;
        }}
      />
    </div>
  );
}
