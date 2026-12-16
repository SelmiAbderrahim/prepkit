"use client";

import { JobButton } from "./job-button";

import { useTranslations } from "next-intl";
import Link from "next/link";
import { useCallback, useEffect, useId, useRef, useState } from "react";

import { pkButtonVariants } from "@/components/prepkit/button";
import { PkCheckbox, pkSelectClass } from "@/components/prepkit/choice";
import { pkControlClass } from "@/components/prepkit/field";
import type { Locale } from "@/lib/i18n/config";
import {
  guideDid,
  guideHandsOff,
  guideTarget,
} from "@/lib/prepkit/guide/entry";
import type { PracticeCompany } from "@/lib/prepkit/interview-ui";
import {
  type BankQuestion,
  JOB_CONSENT_VERSION,
  JOB_POST_MAX,
  JOB_ROUND_TYPES,
  type JobRoundType,
  RESUME_MAX,
  type RoleBrief,
  applyBriefEdit,
  briefForStorage,
  briefProblem,
  hasResumeEvidence,
  jobPostText,
  jobQuestionSet,
  questionSetProblem,
  rankBankQuestions,
  resumeText,
  roleBrief,
  stripContactLines,
  verifyBrief,
} from "@/lib/prepkit/jobs";
import { memberApi } from "@/lib/prepkit/member-client";
import {
  JOB_QUESTIONS_PROMPT_VERSION,
  jobQuestionsPrompt,
} from "@/lib/prepkit/prompts/job-questions";
import {
  ROLE_BRIEF_PROMPT_VERSION,
  roleBriefPrompt,
} from "@/lib/prepkit/prompts/role-brief";
import { extractPdfText } from "@/lib/prepkit/resume-pdf";
import { typedBeforeHydration } from "@/lib/prepkit/typed-before-hydration";
import { cn } from "@/lib/utils";

import { PracticePolicy } from "../interview/policy-panel";
import { ModelConnect, type ModelConnection } from "./model-connect";

type Step = "input" | "brief" | "consent" | "questions";
type Draft = {
  step: Step;
  post: string;
  companyId: string;
  date: string;
  roundType: JobRoundType | "";
  brief: RoleBrief | null;
  jobId: string | null;
  requestId: string;
};
const empty = (): Draft => ({
  step: "input",
  post: "",
  companyId: "",
  date: "",
  roundType: "",
  brief: null,
  jobId: null,
  requestId: crypto.randomUUID(),
});
const AI_POST =
  /\b(llm|large language model|rag|retrieval|ai engineer|agents?|prompt|embedding|machine learning|genai)\b/i;

// The draft is non-key, session-scoped state: removed on sign-out with every
// other `prepkit.` key. The resume is kept only when the member opts in.
const draftKey = (owner: string) => `prepkit.job.draft.${owner}`;
const resumeKey = (owner: string) => `prepkit.job.resume.${owner}`;
function load<T>(key: string): T | null {
  try {
    const raw = window.sessionStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}
function store(key: string, value: unknown) {
  try {
    if (value === null) window.sessionStorage.removeItem(key);
    else window.sessionStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Blocked storage: this tab keeps the work in memory only.
  }
}

/**
 * Targeted prep, from a pasted job post to a saved job with its questions
 * (prompt 67, J.3 to J.8). Every model call runs in this tab with the
 * member's own key. Nothing about the job reaches PrepKit until the consent
 * step; the resume never does, except the quoted lines the member chooses to
 * store with the brief.
 */
export function JobSetup({
  locale,
  owner,
  companies,
}: {
  locale: Locale;
  owner: string;
  companies: PracticeCompany[];
}) {
  const t = useTranslations("prepkit.jobs.setup");
  const id = useId();
  const [draft, setDraft] = useState<Draft>(empty);
  const [resume, setResume] = useState("");
  const [remember, setRemember] = useState(false);
  const [pdf, setPdf] = useState<string | null>(null);
  const [connect, setConnect] = useState<ModelConnection>({
    connection: null,
    model: "",
  });
  const [busy, setBusy] = useState<
    null | "brief" | "save" | "questions" | "pdf"
  >(null);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  const [bank, setBank] = useState<BankQuestion[]>([]);
  const [includeResume, setIncludeResume] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);

  // biome-ignore lint/correctness/useExhaustiveDependencies: mount only; the ids are stable.
  useEffect(() => {
    // Text typed or pasted before hydration is in the DOM, not in state.
    const typedPost = typedBeforeHydration(`${id}-post`);
    const typedResume = typedBeforeHydration(`${id}-resume`);
    const saved = load<Draft>(draftKey(owner));
    if (saved?.step) setDraft(saved);
    else if (typedPost)
      setDraft((current) => ({ ...current, post: typedPost }));
    const kept = load<string>(resumeKey(owner));
    if (typeof kept === "string") {
      setResume(kept);
      setRemember(true);
    } else if (typedResume) setResume(typedResume);
    memberApi()
      .jobs.start.query({ language: locale })
      .then((value) => setBank(value.bank))
      .catch(() => undefined);
  }, [owner, locale]);

  // The tab draft keeps quoted resume lines only when the member chose to
  // remember the resume in this tab.
  const rememberRef = useRef(remember);
  rememberRef.current = remember;
  const save = useCallback(
    (next: Draft) => {
      setDraft(next);
      store(draftKey(owner), {
        ...next,
        brief:
          next.brief && !rememberRef.current
            ? briefForStorage(next.brief, false)
            : next.brief,
      });
    },
    [owner],
  );
  useEffect(() => {
    store(resumeKey(owner), remember && resume ? resume : null);
  }, [owner, remember, resume]);
  const go = (next: Draft) => {
    save(next);
    setError(null);
    window.requestAnimationFrame(() => heading.current?.focus());
  };

  const cleaned = resume.trim() ? stripContactLines(resume) : null;
  const company = companies.find((item) => item.id === draft.companyId);
  const postValid = jobPostText.safeParse(draft.post).success;
  const resumeValid = !cleaned || resumeText.safeParse(cleaned.text).success;
  const failure = (reason: "provider" | "invalid" | "aborted" | "save") =>
    setError(t(`errors.${reason}`));

  const readPdf = async (file: File | undefined) => {
    if (!file) return;
    setBusy("pdf");
    setPdf(null);
    const result = await extractPdfText(file);
    setBusy(null);
    if (result.ok) {
      setResume(result.text.slice(0, RESUME_MAX));
      setPdf(result.truncated ? "truncated" : "read");
    } else setPdf(result.reason);
  };

  const makeBrief = async () => {
    if (!connect.connection || !connect.model || !postValid || !resumeValid)
      return;
    setBusy("brief");
    setError(null);
    setStatus(t("status.brief"));
    const prompt = roleBriefPrompt({
      jobPost: draft.post,
      resume: cleaned?.text ?? null,
      company: company?.name ?? null,
      roundType: draft.roundType || null,
      language: locale,
    });
    const result = await connect.connection.structured({
      ...prompt,
      model: connect.model,
      schema: roleBrief,
      check: (value) => briefProblem(value, draft.post),
    });
    setBusy(null);
    setStatus("");
    if (!result.ok) return failure(result.error);
    go({
      ...draft,
      step: "brief",
      brief: verifyBrief(result.value, draft.post, cleaned?.text ?? null),
    });
  };

  const saveJob = async () => {
    if (!draft.brief || !agreed) return;
    setBusy("save");
    setError(null);
    try {
      const { jobId } = await memberApi().jobs.create.mutate({
        requestId: draft.requestId,
        language: locale,
        jobPost: draft.post,
        companyId: draft.companyId || null,
        interviewDate: draft.date || null,
        roundType: draft.roundType || null,
        // Unticked: the quoted resume lines never leave this browser.
        brief: briefForStorage(draft.brief, includeResume && Boolean(cleaned)),
        includeResumeLines: includeResume && Boolean(cleaned),
        resumeProvided: Boolean(cleaned),
        consent: JOB_CONSENT_VERSION,
        promptVersion: ROLE_BRIEF_PROMPT_VERSION,
      });
      // Prompt 71 P7.3: the server stored the job after the consent step.
      guideDid("job-added");
      go({ ...draft, jobId, step: "questions" });
    } catch {
      failure("save");
    } finally {
      setBusy(null);
    }
  };

  const makeQuestions = async () => {
    if (!draft.brief || !draft.jobId || !connect.connection) return;
    setBusy("questions");
    setError(null);
    setStatus(t("status.questions"));
    const ranked = rankBankQuestions(
      `${draft.post}\n${draft.brief.requirements.map((item) => item.text).join("\n")}`,
      bank,
    );
    const brief = draft.brief;
    const prompt = jobQuestionsPrompt({
      brief,
      bank: ranked,
      language: locale,
      aiEngineering: AI_POST.test(draft.post),
    });
    const ids = new Set(ranked.map((item) => item.id));
    const result = await connect.connection.structured({
      ...prompt,
      model: connect.model,
      schema: jobQuestionSet,
      check: (value) => questionSetProblem(value, brief, ids),
      maxOutputTokens: 6000,
    });
    if (!result.ok) {
      setBusy(null);
      setStatus("");
      return failure(result.error);
    }
    try {
      await memberApi().jobs.saveQuestions.mutate({
        jobId: draft.jobId,
        set: result.value,
        promptVersion: JOB_QUESTIONS_PROMPT_VERSION,
      });
      store(draftKey(owner), null);
      window.location.assign(`/${locale}/member/jobs/${draft.jobId}?created=1`);
    } catch {
      failure("save");
    } finally {
      setBusy(null);
      setStatus("");
    }
  };

  const discard = () => {
    store(draftKey(owner), null);
    store(resumeKey(owner), null);
    setResume("");
    setRemember(false);
    setAgreed(false);
    go(empty());
  };

  const steps: Step[] = ["input", "brief", "consent", "questions"];
  const field = "flex flex-col gap-1.5";
  const hint = "text-xs text-pk-ink-muted";
  return (
    <div className="space-y-6" data-job-setup={draft.step}>
      <ol className="flex flex-wrap gap-2 text-sm" aria-label={t("progress")}>
        {steps.map((step, index) => (
          <li
            key={step}
            aria-current={draft.step === step ? "step" : undefined}
            className={cn(
              "rounded-full border px-3 py-1",
              draft.step === step
                ? "border-pk-accent bg-pk-accent-soft font-medium text-pk-accent-text"
                : "border-pk-line text-pk-ink-muted",
            )}
          >
            {t("stepLabel", { number: index + 1, name: t(`steps.${step}`) })}
          </li>
        ))}
      </ol>
      <h2
        ref={heading}
        tabIndex={-1}
        className="text-lg font-semibold outline-none"
      >
        {t(`steps.${draft.step}`)}
      </h2>
      <p role="status" aria-live="polite" className="text-sm text-pk-ink-muted">
        {status}
      </p>
      {error ? (
        <p
          role="alert"
          className="rounded-pk border border-pk-warning p-3 text-sm"
        >
          {error}
        </p>
      ) : null}

      {draft.step === "input" ? (
        <div className="space-y-5">
          <div className={field} {...guideTarget("job.post")}>
            <label htmlFor={`${id}-post`} className="font-medium">
              {t("post.label")}
            </label>
            <textarea
              id={`${id}-post`}
              className={cn(pkControlClass, "min-h-48 py-3")}
              dir="auto"
              maxLength={JOB_POST_MAX}
              required
              value={draft.post}
              aria-describedby={`${id}-post-hint`}
              aria-invalid={draft.post.length > 0 && !postValid}
              onChange={(event) => save({ ...draft, post: event.target.value })}
            />
            <p id={`${id}-post-hint`} className={hint}>
              {t("post.hint", { count: draft.post.length, max: JOB_POST_MAX })}
              {draft.post.length > 0 && !postValid
                ? ` ${t("post.invalid")}`
                : ""}
            </p>
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <div className={field}>
              <label htmlFor={`${id}-company`} className="text-sm font-medium">
                {t("company")}
              </label>
              <select
                id={`${id}-company`}
                className={pkSelectClass}
                value={draft.companyId}
                onChange={(event) =>
                  save({ ...draft, companyId: event.target.value })
                }
              >
                <option value="">{t("companyNone")}</option>
                {companies.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </div>
            <div className={field}>
              <label htmlFor={`${id}-date`} className="text-sm font-medium">
                {t("date")}
              </label>
              <input
                id={`${id}-date`}
                type="date"
                className={pkControlClass}
                value={draft.date}
                onChange={(event) =>
                  save({ ...draft, date: event.target.value })
                }
              />
            </div>
            <div className={field}>
              <label htmlFor={`${id}-round`} className="text-sm font-medium">
                {t("round")}
              </label>
              <select
                id={`${id}-round`}
                className={pkSelectClass}
                value={draft.roundType}
                onChange={(event) =>
                  save({
                    ...draft,
                    roundType: event.target.value as JobRoundType | "",
                  })
                }
              >
                <option value="">{t("roundNone")}</option>
                {JOB_ROUND_TYPES.map((value) => (
                  <option key={value} value={value}>
                    {t(`rounds.${value}`)}
                  </option>
                ))}
              </select>
            </div>
          </div>
          {company ? (
            <PracticePolicy company={company} locale={locale} />
          ) : null}
          <p className="text-sm text-pk-ink-muted">{t("draftNotice")}</p>
          <fieldset className="space-y-3 rounded-pk-lg border border-pk-line p-4">
            <legend className="px-1 font-medium">{t("resume.legend")}</legend>
            <p className={hint}>{t("resume.why")}</p>
            <div className={field}>
              <label htmlFor={`${id}-pdf`} className="text-sm font-medium">
                {t("resume.pdf")}
              </label>
              <input
                id={`${id}-pdf`}
                type="file"
                accept="application/pdf"
                className="text-sm"
                disabled={busy === "pdf"}
                onChange={(event) => void readPdf(event.target.files?.[0])}
              />
              <p role="status" className={hint}>
                {busy === "pdf"
                  ? t("resume.reading")
                  : pdf
                    ? t(`resume.pdfResult.${pdf}`)
                    : ""}
              </p>
            </div>
            <div className={field}>
              <label htmlFor={`${id}-resume`} className="text-sm font-medium">
                {t("resume.paste")}
              </label>
              <textarea
                id={`${id}-resume`}
                className={cn(pkControlClass, "min-h-32 py-3")}
                dir="auto"
                maxLength={RESUME_MAX}
                value={resume}
                aria-invalid={!resumeValid}
                onChange={(event) => setResume(event.target.value)}
              />
              {!resumeValid ? (
                <p className="text-sm text-pk-danger">{t("resume.invalid")}</p>
              ) : null}
            </div>
            <PkCheckbox
              id={`${id}-remember`}
              checked={remember}
              onChange={(event) => setRemember(event.target.checked)}
              label={t("resume.remember")}
              hint={t("resume.rememberHint")}
            />
            {cleaned ? (
              <details className="rounded-pk border border-pk-line p-3 text-sm">
                <summary className="cursor-pointer font-medium">
                  {t("resume.preview", { count: cleaned.removed })}
                </summary>
                <pre
                  dir="auto"
                  // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling region must be reachable by keyboard (WCAG 2.1.1).
                  tabIndex={0}
                  aria-label={t("resume.preview", { count: cleaned.removed })}
                  className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap break-words font-sans"
                >
                  {cleaned.text}
                </pre>
              </details>
            ) : (
              <p className={hint}>{t("resume.skipped")}</p>
            )}
          </fieldset>
          <p className="text-sm text-pk-ink-muted" data-job-provider-notice>
            {t("providerNotice")}
          </p>
        </div>
      ) : null}

      {/* One key leaf for the whole flow. It never remounts, because
          unmounting clears the key; it is hidden on steps without a call. */}
      <div
        hidden={draft.step !== "input" && draft.step !== "questions"}
        data-job-key-slot
        // Prompt 71 P7.3: the guide never focuses, reads or fills the key.
        {...guideHandsOff()}
      >
        <ModelConnect
          locale={locale}
          owner={owner}
          onChange={setConnect}
          disabled={busy !== null}
        />
      </div>
      {draft.step === "input" ? (
        <div
          className="flex flex-wrap gap-3"
          {...guideTarget("job.brief-action")}
        >
          <JobButton
            onClick={() => void makeBrief()}
            disabled={
              busy !== null ||
              !postValid ||
              !resumeValid ||
              !connect.connection ||
              !connect.model
            }
            aria-busy={busy === "brief"}
          >
            {busy === "brief" ? t("status.brief") : t("makeBrief")}
          </JobButton>
          {draft.post ? (
            <JobButton
              variant="ghost"
              onClick={discard}
              disabled={busy !== null}
            >
              {t("discard")}
            </JobButton>
          ) : null}
        </div>
      ) : null}
      {draft.step === "brief" && draft.brief ? (
        <div {...guideTarget("job.brief")}>
          <BriefEditor
            brief={draft.brief}
            hasResume={Boolean(cleaned)}
            onChange={(brief) => save({ ...draft, brief })}
            onBack={() => go({ ...draft, step: "input", brief: null })}
            onNext={() => go({ ...draft, step: "consent" })}
          />
        </div>
      ) : null}

      {draft.step === "consent" && draft.brief ? (
        <section
          className="space-y-4"
          data-job-consent
          {...guideTarget("job.consent")}
        >
          <p>{t("consent.what")}</p>
          <ul className="list-disc space-y-1 ps-5 text-sm">
            <li>{t("consent.post")}</li>
            <li>{t("consent.brief")}</li>
            <li>{t("consent.where")}</li>
            <li>{t("consent.control")}</li>
            <li>{t("consent.notStored")}</li>
          </ul>
          {cleaned ? (
            <PkCheckbox
              id={`${id}-include`}
              checked={includeResume}
              onChange={(event) => setIncludeResume(event.target.checked)}
              label={t("consent.includeResume")}
              hint={t("consent.includeResumeHint")}
            />
          ) : null}
          <PkCheckbox
            id={`${id}-agree`}
            checked={agreed}
            onChange={(event) => setAgreed(event.target.checked)}
            label={t("consent.agree")}
          />
          <div className="flex flex-wrap gap-3">
            <JobButton
              onClick={() => void saveJob()}
              disabled={!agreed || busy !== null}
              aria-busy={busy === "save"}
            >
              {t("consent.save")}
            </JobButton>
            <JobButton
              variant="secondary"
              onClick={() => go({ ...draft, step: "brief" })}
              disabled={busy !== null}
            >
              {t("back")}
            </JobButton>
          </div>
        </section>
      ) : null}

      {draft.step === "questions" && draft.jobId ? (
        <section className="space-y-4">
          <p className="text-sm">{t("questions.intro")}</p>
          <p className="text-sm text-pk-ink-muted">
            {t("questions.providerNotice")}
          </p>
          <div className="flex flex-wrap gap-3">
            <JobButton
              onClick={() => void makeQuestions()}
              disabled={busy !== null || !connect.connection || !connect.model}
              aria-busy={busy === "questions"}
            >
              {busy === "questions"
                ? t("status.questions")
                : t("questions.make")}
            </JobButton>
            <Link
              href={`/${locale}/member/jobs/${draft.jobId}`}
              className={pkButtonVariants({ variant: "secondary" })}
            >
              {t("questions.later")}
            </Link>
          </div>
        </section>
      ) : null}
    </div>
  );
}

/** Rename, reweigh or remove requirements; quotes stay as found. */
function BriefEditor({
  brief,
  hasResume,
  onChange,
  onBack,
  onNext,
}: {
  brief: RoleBrief;
  hasResume: boolean;
  onChange: (brief: RoleBrief) => void;
  onBack: () => void;
  onNext: () => void;
}) {
  const t = useTranslations("prepkit.jobs.setup");
  const tb = useTranslations("prepkit.jobs.brief");
  const id = useId();
  const edit = (patch: Parameters<typeof applyBriefEdit>[1]) =>
    onChange(applyBriefEdit(brief, patch));
  const current = {
    title: brief.title,
    company: brief.company,
    requirements: brief.requirements.map(({ id, text, importance }) => ({
      id,
      text,
      importance,
    })),
  };
  if (brief.postKind === "not_a_job_post" || !brief.requirements.length)
    return (
      <section className="space-y-3" data-job-brief="not-a-job-post">
        <p>{tb("notAJobPost")}</p>
        <JobButton variant="secondary" onClick={onBack}>
          {t("back")}
        </JobButton>
      </section>
    );
  return (
    <section className="space-y-5" data-job-brief="ok">
      {!brief.technical ? (
        <p className="rounded-pk border border-pk-warning p-3 text-sm">
          {tb("notTechnical")}
        </p>
      ) : null}
      {!hasResume ? (
        <p className="text-sm text-pk-ink-muted">{tb("noResume")}</p>
      ) : null}
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${id}-title`} className="text-sm font-medium">
          {tb("title")}
        </label>
        <input
          id={`${id}-title`}
          className={pkControlClass}
          dir="auto"
          maxLength={160}
          value={brief.title}
          onChange={(event) =>
            event.target.value.trim() &&
            edit({ ...current, title: event.target.value })
          }
        />
      </div>
      <p className="text-sm">
        {tb("seniority", { level: tb(`levels.${brief.seniority.level}`) })}
        {brief.rounds.length
          ? ` · ${tb("rounds", {
              rounds: brief.rounds
                .map((round) => t(`rounds.${round.type}`))
                .join(", "),
            })}`
          : ""}
      </p>
      <ol className="space-y-4">
        {brief.requirements.map((item, index) => (
          <li
            key={item.id}
            className="space-y-2 rounded-pk-lg border border-pk-line p-4"
            data-job-requirement={item.id}
          >
            <div className="flex flex-wrap items-end gap-3">
              <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                <label
                  htmlFor={`${id}-${item.id}`}
                  className="text-sm font-medium"
                >
                  {tb("requirement", { number: index + 1 })}
                </label>
                <input
                  id={`${id}-${item.id}`}
                  className={pkControlClass}
                  dir="auto"
                  maxLength={200}
                  value={item.text}
                  onChange={(event) =>
                    event.target.value.trim() &&
                    edit({
                      ...current,
                      requirements: current.requirements.map((row) =>
                        row.id === item.id
                          ? { ...row, text: event.target.value }
                          : row,
                      ),
                    })
                  }
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor={`${id}-${item.id}-importance`}
                  className="text-sm font-medium"
                >
                  {tb("importance")}
                </label>
                <select
                  id={`${id}-${item.id}-importance`}
                  className={pkSelectClass}
                  value={item.importance}
                  onChange={(event) =>
                    edit({
                      ...current,
                      requirements: current.requirements.map((row) =>
                        row.id === item.id
                          ? {
                              ...row,
                              importance: event.target.value as "must" | "nice",
                            }
                          : row,
                      ),
                    })
                  }
                >
                  <option value="must">{tb("must")}</option>
                  <option value="nice">{tb("nice")}</option>
                </select>
              </div>
              <JobButton
                variant="ghost"
                disabled={brief.requirements.length === 1}
                aria-label={tb("remove", { number: index + 1 })}
                onClick={() =>
                  edit({
                    ...current,
                    requirements: current.requirements.filter(
                      (row) => row.id !== item.id,
                    ),
                  })
                }
              >
                {tb("removeShort")}
              </JobButton>
            </div>
            <p className="text-xs text-pk-ink-muted">{tb("fromPost")}</p>
            <blockquote
              dir="auto"
              className="whitespace-pre-wrap break-words border-s-2 border-pk-line-strong ps-3 text-sm"
            >
              {item.quote}
            </blockquote>
            <p className="text-xs text-pk-ink-muted">
              {item.resumeQuote
                ? tb("fromResume")
                : hasResume && hasResumeEvidence(item)
                  ? tb("matchedNotKept")
                  : hasResume
                    ? tb("noEvidence")
                    : ""}
            </p>
            {item.resumeQuote ? (
              <blockquote
                dir="auto"
                className="whitespace-pre-wrap break-words border-s-2 border-pk-accent ps-3 text-sm"
              >
                {item.resumeQuote}
              </blockquote>
            ) : null}
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap gap-3">
        <JobButton onClick={onNext}>{t("next")}</JobButton>
        <JobButton variant="secondary" onClick={onBack}>
          {t("back")}
        </JobButton>
      </div>
    </section>
  );
}
