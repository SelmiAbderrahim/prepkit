"use client";

import { PkButton, pkButtonVariants } from "@/components/prepkit/button";
import { useOnline } from "@/components/prepkit/detail/use-member";
import { pkControlClass } from "@/components/prepkit/field";
import { type PkNotice, PkNoticeArea } from "@/components/prepkit/notice-area";
import type { Locale } from "@/lib/i18n/config";
import {
  clearAnonymousState,
  readAnonymousHandoff,
} from "@/lib/prepkit/anonymous-state";
import {
  guideDid,
  guideHandsOff,
  guideTarget,
} from "@/lib/prepkit/guide/entry";
import {
  type InterviewReport,
  type InterviewSettings,
  RUBRIC_CRITERIA,
  type RubricCriterionResult,
  interviewText,
  redactInterviewText,
} from "@/lib/prepkit/interview";
import {
  type ChatTransport,
  type InterviewConnection,
  InterviewKeyEntry,
  type InterviewKeyTestOutcome,
  type UIMessage,
  type UIMessageChunk,
  useChat,
} from "@/lib/prepkit/interview-browser";
import {
  type PracticeCompany,
  type PracticeSession,
  type PracticeWork,
  emptyPracticeWork,
  practiceError,
  practiceSessionId,
  readPracticeWork,
  savePracticeWork,
  transcriptMarkdown,
} from "@/lib/prepkit/interview-ui";
import {
  type LandingPracticeDraft,
  isLandingPracticeDraft,
  landingDraftMatches,
  landingQuestionId,
} from "@/lib/prepkit/landing";
import {
  type BatchedAnnouncer,
  createBatchedAnnouncer,
} from "@/lib/prepkit/live-announcer";
import { PREPKIT_PATHS, authFlowHref } from "@/lib/prepkit/navigation";
import {
  type PracticeQuestionSource,
  type PracticeSetupStep,
  finishBlock,
  practiceSetupOrigin,
  questionBlock,
  questionStepComplete,
  reachablePracticeStep,
  readPracticeSetup,
  savePracticeSetup,
  sendBlock,
  startBlock,
} from "@/lib/prepkit/practice-setup";
import type { PracticeQuestion } from "@/lib/prepkit/question-modes";
import { trpc } from "@/lib/trpc/client";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { ReportFoot } from "../member/report-foot";
import { CostEstimate } from "./cost-estimate";
import { KeyConnect, OpenRouterKeyLink } from "./key-connect";
import { ModelCombobox } from "./model-combobox";
import { PracticePolicy } from "./policy-panel";
import { BlockedReason, PracticeSetup, SetupActions } from "./practice-setup";
import { PracticeSkeleton } from "./practice-skeleton";
import { ProviderPicker } from "./provider-picker";
import { SetupQuestionStep } from "./setup-question-step";
import { SetupSettingsStep } from "./setup-settings-step";

export type PracticeProps = {
  locale: Locale;
  owner: string;
  companies: PracticeCompany[];
  company: string;
  role: string;
  /** Prompt 41: optional server-rendered content shown under a report. */
  reportFooter?: ReactNode;
  /** Mode carried from a landing call to action (`?mode=`). */
  initialMode?: InterviewSettings["mode"];
  /**
   * `?draft=1`: a "try this question" answer written on the landing page
   * before sign-in may be waiting in this browser's anonymous handoff. It
   * is restored straight into the first message when nothing else is in
   * progress; without the flag, or with work in progress, it is offered.
   */
  landingDraft?: boolean;
  /**
   * Prompt 61 P2.3: an approved catalog question that the practice page
   * validated on the server (`?question=<slug>`). Its mode is preselected;
   * the session records it only while that mode is kept.
   */
  question?: PracticeQuestion | null;
  /**
   * Prompt 62 P1-10: the legal pages linked from the practice notice. The
   * notice, the home-draft banner and (in a session) the company policy
   * share one SF.12 notice area above the wizard.
   */
  noticeLinks?: { href: string; label: string }[];
  /** Prompt 67: targeted prep is switched on; offer it in step 1. */
  jobs?: boolean;
  /** Prompt 67 R.10: AI-allowed round cards in step 1. */
  rounds?: boolean;
  /** Prompt 67 M.1: the report foot with the member's drills. */
  drills?: boolean;
};
const control = pkControlClass;
type ErrorKind =
  | ReturnType<typeof practiceError>
  | "provider"
  | "validation"
  | "storage"
  | null;

function messagesFor(session: PracticeSession): UIMessage[] {
  return session.transcript.map((turn) => ({
    id: turn.id,
    role: turn.role,
    parts: [{ type: "text", text: turn.content }],
  }));
}

/**
 * Every graded dimension of a report with its visible name, core first. An
 * extension has a catalog label; a job-scoped one keeps the name stored with
 * the session, which is member data and stays plain text.
 */
function reportRows(
  current: PracticeSession,
  label: (key: string) => string,
): Array<{ key: string; name: string; item: RubricCriterionResult }> {
  const report = current.report?.report;
  if (!report) return [];
  const job = new Map(
    (current.session.rubric?.job ?? []).map((item) => [
      item.key as string,
      item,
    ]),
  );
  return [
    ...RUBRIC_CRITERIA.map((key) => ({
      key: key as string,
      name: label(key),
      item: report[key],
    })),
    ...Object.entries(report.extensions ?? {}).map(([key, item]) => ({
      key,
      name: job.get(key)?.name ?? label(key),
      item,
    })),
  ].filter((row) => row.item);
}

function updateUrl(id: string | null) {
  const url = new URL(window.location.href);
  if (id) url.searchParams.set("session", id);
  else url.searchParams.delete("session");
  window.history.replaceState(null, "", url.pathname + url.search);
}

export function Practice({
  locale,
  owner,
  companies,
  company,
  role,
  reportFooter,
  initialMode,
  landingDraft = false,
  question = null,
  noticeLinks = [],
  jobs = false,
  rounds = false,
  drills = false,
}: PracticeProps) {
  const t = useTranslations("prepkit.practice");
  const i = useTranslations("prepkit.interview");
  const search = useSearchParams();
  const initialSession = useRef(practiceSessionId(search.get("session")));
  const utils = trpc.useUtils();
  const api = useMemo(() => utils.client.interview, [utils.client]);
  const online = useOnline();
  const [ready, setReady] = useState(false);
  const [session, setSession] = useState<PracticeSession | null>(null);
  const [work, setWork] = useState<PracticeWork>({ ...emptyPracticeWork });
  const workRef = useRef(work);
  const connection = useRef<InterviewConnection | null>(null);
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState<ErrorKind>(null);
  const [phase, setPhase] = useState<
    "idle" | "loading" | "creating" | "streaming" | "saving" | "report"
  >("loading");
  const [elapsed, setElapsed] = useState(0);
  const [started, setStarted] = useState(false);
  useEffect(() => {
    if (!started) return;
    const timer = window.setTimeout(() => setStarted(false), 1600);
    return () => window.clearTimeout(timer);
  }, [started]);
  const [mode, setMode] = useState<InterviewSettings["mode"]>(
    question?.mode ?? initialMode ?? "technical",
  );
  // The landing answer, read once on mount (prompt 61). It becomes the
  // member's first message (question quoted, then the answer), shown and
  // editable before any key is entered, and goes through the normal
  // reserve-and-complete flow: no interviewer turn is ever written that a
  // provider did not produce. The handoff is removed only after this tab
  // has saved the restored text; existing work is never replaced silently.
  const [carried, setCarried] = useState<LandingPracticeDraft | null>(null);
  const [handoff, setHandoff] = useState<"offer" | "conflict" | null>(null);
  const [firstMessage, setFirstMessage] = useState(false);
  const [handoffBlocked, setHandoffBlocked] = useState(false);
  const [kept, setKept] = useState<"pending" | "shown" | null>(null);
  const landingFlag = useRef(landingDraft);
  const preselected = useRef(Boolean(question));
  const [persona, setPersona] =
    useState<InterviewSettings["persona"]>("neutral");
  const [language, setLanguage] = useState<Locale>(locale);
  const [model, setModel] = useState("");
  const [companyId, setCompanyId] = useState(
    companies.find((item) => item.slug === company || item.id === company)
      ?.id ?? "",
  );
  const [targetRole, setTargetRole] = useState(redactInterviewText(role));
  // Four setup steps keep the preparation controls short. Non-secret choices persist per tab
  // (`practice-setup.ts`) for the same practice intent; the key never does.
  const [step, setStep] = useState<PracticeSetupStep>("question");
  const [source, setSource] = useState<PracticeQuestionSource>(
    question ? "catalog" : "interviewer",
  );
  const [picked, setPicked] = useState<PracticeQuestion | null>(question);
  const [landing, setLanding] = useState<{
    mode: InterviewSettings["mode"];
    question: string;
  } | null>(null);
  const [cleared, setCleared] = useState<InterviewSettings["mode"] | null>(
    null,
  );
  const [keyOutcome, setKeyOutcome] = useState<InterviewKeyTestOutcome | null>(
    null,
  );
  // The intent this page was opened with; a refresh or sign-in return keeps it.
  const origin = useRef(
    practiceSetupOrigin({
      questionId: question?.id ?? null,
      mode: initialMode ?? null,
      company,
      role,
    }),
  );
  const creation = useRef<{
    requestId: string;
    settings: InterviewSettings;
  } | null>(null);
  const reportRetry = useRef<InterviewReport | null>(null);
  const reportedSession = useRef<string | null>(null);
  const abort = useRef<AbortController | null>(null);
  // Screen readers hear the streamed reply in phrase-sized batches through a
  // separate polite region; the visible log stays silent (prompt 53).
  const [announcement, setAnnouncement] = useState("");
  const [heard, setHeard] = useState(false);
  const announcer = useRef<BatchedAnnouncer | null>(null);
  announcer.current ??= createBatchedAnnouncer({ onFlush: setAnnouncement });
  useEffect(() => () => announcer.current?.reset(), []);
  const busy = !["idle"].includes(phase);
  const reportMode = session?.report ? session.session.mode : null;
  const reportSessionId = session?.report ? session.session.id : null;
  useEffect(() => {
    // One consented view event per report; no transcript or score leaves.
    if (!reportMode || !reportSessionId) return;
    if (reportedSession.current === reportSessionId) return;
    reportedSession.current = reportSessionId;
  }, [reportMode, reportSessionId]);
  // P2.6: the catalog is lazy; the model picker asks for it when idle or used.
  const [catalogWanted, setCatalogWanted] = useState(false);
  const requestCatalog = useCallback(() => setCatalogWanted(true), []);
  const models = trpc.interview.models.useQuery(undefined, {
    enabled: catalogWanted,
    retry: false,
    refetchOnWindowFocus: false,
  });
  const selectedModel = models.data?.models.find((item) => item.id === model);

  const restore = useRef<(draft: LandingPracticeDraft) => void>(() => {});
  restore.current = (draft) => {
    const next: PracticeWork = {
      ...emptyPracticeWork,
      draft: t("landingDraft", {
        question: draft.question,
        answer: draft.answer,
      }),
    };
    workRef.current = next;
    setWork(next);
    setMode(draft.mode);
    // P2.2: the landing question (`landing:<mode>`) counts as chosen.
    setLanding({ mode: draft.mode, question: draft.question });
    setSource("landing");
    setCleared(null);
    setCarried(null);
    setHandoff(null);
    setFirstMessage(true);
    const saved = savePracticeWork(owner, next);
    if (saved) clearAnonymousState("interviewDraft");
    setHandoffBlocked(!saved);
    setKept((current) => current ?? "pending");
  };
  useEffect(() => {
    // Announce once, after the live region is on the page.
    if (!ready || kept !== "pending") return;
    const timer = window.setTimeout(() => setKept("shown"), 150);
    return () => window.clearTimeout(timer);
  }, [ready, kept]);

  const persist = useCallback(
    (next: PracticeWork) => {
      workRef.current = next;
      setWork(next);
      if (!savePracticeWork(owner, next)) setError("storage");
    },
    [owner],
  );
  useEffect(() => {
    // Key-free setup only; a blocked store simply means no restore later.
    if (!ready) return;
    savePracticeSetup(owner, origin.current, {
      step,
      mode,
      source,
      question: picked,
      landing,
      persona,
      language,
      companyId,
      role: targetRole,
      model,
    });
  }, [
    ready,
    owner,
    step,
    mode,
    source,
    picked,
    landing,
    persona,
    language,
    companyId,
    targetRole,
    model,
  ]);
  // Settings and Connect need the catalog; ask for it as soon as they open.
  useEffect(() => {
    if (step !== "question") setCatalogWanted(true);
  }, [step]);
  const changeMode = (next: InterviewSettings["mode"]) => {
    setMode(next);
    // An incompatible question is removed, with a notice; never kept silently.
    if (source === "catalog" && picked && picked.mode !== next) {
      setPicked(null);
      setCleared(picked.mode);
    } else if (source === "landing" && landing && landing.mode !== next) {
      setSource("interviewer");
      setCleared(landing.mode);
    }
  };
  const changeSource = (next: PracticeQuestionSource) => {
    setSource(next);
    setCleared(null);
    if (next === "landing" && landing) setMode(landing.mode);
  };
  const pickQuestion = (next: PracticeQuestion) => {
    setPicked(next);
    setCleared(null);
  };
  const restoredReview = useRef(false);
  const onConnection = useCallback((next: InterviewConnection | null) => {
    connection.current = next;
    setConnected(Boolean(next));
    if (next && restoredReview.current) {
      restoredReview.current = false;
      setStep((current) => (current === "connect" ? "review" : current));
    }
  }, []);
  // Only the key leaf's first mount may restore review: the leaf's mount
  // effect runs before this one in the same commit, so a key typed later
  // never skips the member ahead.
  useEffect(() => {
    if (ready) restoredReview.current = false;
  }, [ready]);
  const load = useCallback(
    async (id: string) => {
      const result = await api.read.query({ sessionId: id });
      setSession(result);
      return result;
    },
    [api],
  );

  // Transport callbacks read current state without replacing useChat's transport.
  const runner = useRef<
    (
      signal: AbortSignal | undefined,
      emit: (text: string) => void,
    ) => Promise<void>
  >(async () => {});
  const transport = useMemo<ChatTransport<UIMessage>>(
    () => ({
      reconnectToStream: async () => null,
      sendMessages: async ({ abortSignal }) =>
        new ReadableStream<UIMessageChunk>({
          async start(controller) {
            const id = crypto.randomUUID();
            let previous = "";
            controller.enqueue({ type: "start", messageId: id });
            controller.enqueue({ type: "text-start", id });
            try {
              await runner.current(abortSignal, (text) => {
                // Redaction snapshots must extend the already-safe prefix.
                if (!text.startsWith(previous)) throw new Error("practice");
                const delta = text.slice(previous.length);
                previous = text;
                if (delta)
                  controller.enqueue({ type: "text-delta", id, delta });
              });
              controller.enqueue({ type: "text-end", id });
              controller.enqueue({ type: "finish" });
              controller.close();
            } catch {
              controller.error(new Error("practice"));
            }
          },
        }),
    }),
    [],
  );
  const acceptedMessages = useRef<UIMessage[] | null>(null);
  const replaceMessages = useRef<(messages: UIMessage[]) => void>(() => {});
  const chat = useChat({
    transport,
    onError: () => {},
    onFinish: () => {
      if (acceptedMessages.current) {
        replaceMessages.current(acceptedMessages.current);
        acceptedMessages.current = null;
      }
    },
  });
  const setMessages = chat.setMessages;
  replaceMessages.current = setMessages;

  useEffect(() => {
    let alive = true;
    const saved = readPracticeWork(owner);
    const requested = initialSession.current;
    const id = requested ?? saved.sessionId;
    const initial =
      requested && requested !== saved.sessionId
        ? { ...emptyPracticeWork, sessionId: requested }
        : saved;
    workRef.current = initial;
    setWork(initial);
    if (initial.draft) setFirstMessage(true);
    const setup = readPracticeSetup(owner, origin.current);
    if (setup) {
      setStep(reachablePracticeStep(setup));
      // A key kept for this tab reconnects when the key leaf mounts, right
      // after this page is ready; a saved review step then returns to review.
      restoredReview.current = setup.step === "review";
      setMode(setup.mode);
      setSource(setup.source);
      setPicked(setup.question);
      setLanding(setup.landing);
      setPersona(setup.persona);
      setLanguage(setup.language);
      setCompanyId(setup.companyId);
      setTargetRole(redactInterviewText(setup.role));
      setModel(setup.model);
    }
    const stored = readAnonymousHandoff("interviewDraft");
    if (stored !== null && !isLandingPracticeDraft(stored))
      clearAnonymousState("interviewDraft");
    if (isLandingPracticeDraft(stored)) {
      const inProgress = Boolean(id || initial.draft.trim() || initial.attempt);
      // P1-6: restore straight away only into a matching setup (the home
      // CTA opens Practice with the draft's mode and no catalog question).
      if (landingFlag.current && !inProgress && !preselected.current)
        restore.current(stored);
      else {
        setCarried(stored);
        setHandoff(inProgress ? "conflict" : "offer");
      }
    }
    setReady(true);
    if (!id) {
      setPhase("idle");
      return () => abort.current?.abort();
    }
    void load(id)
      .then((result) => {
        if (!alive) return;
        setMessages(messagesFor(result));
        const draft = initial.draft || result.pendingAttempt?.content || "";
        persist({ sessionId: id, draft, attempt: initial.attempt });
        updateUrl(id);
      })
      .catch((failure) => {
        if (alive) setError(practiceError(failure));
      })
      .finally(() => {
        if (alive) setPhase("idle");
      });
    return () => {
      alive = false;
      abort.current?.abort();
    };
    // The query identifies the initial session; replaceState keeps its URL current.
  }, [owner, load, persist, setMessages]);

  useEffect(() => {
    if (!session) return;
    const tick = () =>
      setElapsed(
        Math.max(
          0,
          Math.floor(
            ((session.session.endedAt
              ? new Date(session.session.endedAt).getTime()
              : Date.now()) -
              new Date(session.session.startedAt).getTime()) /
              1000,
          ),
        ),
      );
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [session]);

  runner.current = async (signal, emit) => {
    const current = session;
    if (!current || !connection.current) {
      setError("validation");
      throw new Error("practice");
    }
    let attempt = workRef.current.attempt;
    acceptedMessages.current = null;
    reportRetry.current = null;
    abort.current = new AbortController();
    const requestSignal = signal
      ? AbortSignal.any([signal, abort.current.signal])
      : abort.current.signal;
    setError(null);
    try {
      // A saved response retries only the idempotent server acknowledgement.
      if (!attempt?.response) {
        if (current.pendingAttempt)
          await api.release.mutate({
            sessionId: current.session.id,
            requestId: current.pendingAttempt.requestId,
          });
        const draft = connection.current.sanitize(workRef.current.draft);
        if (!interviewText.safeParse(draft).success) {
          setError("validation");
          throw new Error("practice");
        }
        attempt = { requestId: crypto.randomUUID(), draft };
        persist({ ...workRef.current, draft, attempt });
        announcer.current?.reset();
        setAnnouncement("");
        setHeard(false);
        setPhase("streaming");
        const prepared = await api.prepare.mutate({
          sessionId: current.session.id,
          requestId: attempt.requestId,
          content: draft,
        });
        try {
          const response = await connection.current.turn({
            model: prepared.session.model,
            system: prepared.system,
            transcript: prepared.transcript,
            content: draft,
            signal: requestSignal,
            onText: (text) => {
              if (text) setHeard(true);
              announcer.current?.push(text);
              emit(text);
            },
          });
          emit(response);
          announcer.current?.push(response);
          announcer.current?.finish();
          attempt = { ...attempt, response };
          persist({ ...workRef.current, attempt });
        } catch {
          announcer.current?.finish();
          setError("provider");
          await api.release.mutate({
            sessionId: current.session.id,
            requestId: attempt.requestId,
          });
          persist({ ...workRef.current, attempt: null });
          throw new Error("provider");
        }
      } else emit(attempt.response);
      setPhase("saving");
      await api.complete.mutate({
        sessionId: current.session.id,
        requestId: attempt.requestId,
        content: attempt.response,
      });
      persist({ sessionId: current.session.id, draft: "", attempt: null });
      acceptedMessages.current = messagesFor(await load(current.session.id));
      // The reply is now in the saved transcript; an empty live region keeps
      // browse-mode readers from meeting the same text twice.
      setAnnouncement("");
    } catch (failure) {
      if (
        !(
          failure instanceof Error &&
          ["practice", "provider"].includes(failure.message)
        )
      )
        setError(practiceError(failure));
      throw new Error("practice");
    } finally {
      setPhase("idle");
    }
  };

  const send = () => {
    if (busy || !online || !connected || !session) return;
    const draft = connection.current?.sanitize(workRef.current.draft) ?? "";
    if (!interviewText.safeParse(draft).success) {
      setError("validation");
      return;
    }
    setMessages(messagesFor(session));
    chat.clearError();
    void chat.sendMessage({ text: draft });
  };
  const start = async () => {
    if (!connected) {
      setError("validation");
      return;
    }
    setPhase("creating");
    setError(null);
    const settings: InterviewSettings = {
      provider: "openrouter",
      // Only an id from the loaded eligible catalog; the server checks again.
      model: selectedModel?.id ?? "",
      mode,
      persona,
      language,
      companyId: companyId || null,
      // Prompt 67: either kind of question reaches the interviewer through
      // the session's question plan, which the server builds from this id.
      ...(source === "catalog" && picked && mode === picked.mode
        ? picked.origin === "original"
          ? { originalQuestionId: picked.id }
          : { questionId: picked.id }
        : {}),
    };
    const opensWithQuestion =
      source === "catalog" && picked !== null && mode === picked.mode;
    if (
      !creation.current ||
      JSON.stringify(creation.current.settings) !== JSON.stringify(settings)
    )
      creation.current = { requestId: crypto.randomUUID(), settings };
    try {
      const created = await api.create.mutate({
        ...settings,
        requestId: creation.current.requestId,
      });
      persist({ ...workRef.current, sessionId: created.session.id });
      updateUrl(created.session.id);
      // Prompt 71 P7.3: the server created the session. No key or text goes
      // with the signal; a running guide only moves on.
      guideDid("practice-started");
      const result = await load(created.session.id);
      setStarted(true);
      const draft =
        connection.current?.sanitize(
          workRef.current.draft ||
            (opensWithQuestion && picked
              ? t("openingQuestion", { question: picked.title })
              : t("opening", { role: targetRole || t("generalRole") })),
        ) ?? "";
      persist({ sessionId: result.session.id, draft, attempt: null });
      setMessages(messagesFor(result));
      updateUrl(result.session.id);
      // The next "Set up another session" starts at step 1 with these choices.
      setStep("question");
    } catch (failure) {
      setError(practiceError(failure));
    } finally {
      setPhase("idle");
    }
  };
  const finish = async () => {
    if (!session || !connection.current || busy) return;
    setPhase("report");
    setError(null);
    abort.current = new AbortController();
    try {
      if (workRef.current.attempt?.response) {
        setError("conflict");
        return;
      }
      if (session.pendingAttempt)
        await api.release.mutate({
          sessionId: session.session.id,
          requestId: session.pendingAttempt.requestId,
        });
      const latest = await load(session.session.id);
      reportRetry.current ??= await connection.current.report({
        model: latest.session.model,
        system: latest.system,
        transcript: latest.transcript,
        ...(latest.session.rubric ? { rubric: latest.session.rubric } : {}),
        signal: abort.current.signal,
      });
      await api.finish.mutate({
        sessionId: latest.session.id,
        report: reportRetry.current,
      });
      await load(latest.session.id);
      reportRetry.current = null;
    } catch (failure) {
      setError(
        practiceError(failure) === "retry"
          ? "provider"
          : practiceError(failure),
      );
    } finally {
      setPhase("idle");
    }
  };
  const reload = async () => {
    const discardExpiredResponse = error === "conflict";
    setError(null);
    setPhase("loading");
    try {
      if (workRef.current.sessionId) {
        const latest = await load(workRef.current.sessionId);
        setMessages(messagesFor(latest));
        if (
          workRef.current.attempt &&
          (discardExpiredResponse || !workRef.current.attempt.response)
        ) {
          await api.release.mutate({
            sessionId: latest.session.id,
            requestId: workRef.current.attempt.requestId,
          });
          persist({ ...workRef.current, attempt: null });
          await load(latest.session.id);
        }
      }
      await models.refetch();
    } catch (failure) {
      setError(practiceError(failure));
    } finally {
      setPhase("idle");
    }
  };
  const newSession = () => {
    setSession(null);
    setMessages([]);
    creation.current = null;
    reportRetry.current = null;
    persist({ ...emptyPracticeWork });
    setFirstMessage(false);
    setError(null);
    setStep("question");
    updateUrl(null);
  };
  const takeCarried = () => {
    if (!carried || busy || workRef.current.attempt) return;
    if (session || workRef.current.sessionId) {
      setSession(null);
      setMessages([]);
      creation.current = null;
      reportRetry.current = null;
      setError(null);
      updateUrl(null);
    }
    restore.current(carried);
  };
  const dropCarried = () => {
    clearAnonymousState("interviewDraft");
    setCarried(null);
    setHandoff(null);
  };
  const exportTranscript = (current: PracticeSession) => {
    const blob = new Blob(
      [
        transcriptMarkdown(current, {
          title: t("title"),
          user: t("you"),
          assistant: t("interviewer"),
        }),
      ],
      { type: "text/markdown;charset=utf-8" },
    );
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "prepkit-practice.md";
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const selectedCompany = companies.find(
    (item) => item.id === (session?.session.companyId ?? companyId),
  );
  const completed = session?.session.status === "completed";
  const dimensions = session
    ? reportRows(session, (key) => i(`rubric.${key}`))
    : [];
  const returnPath = `/${locale}/member/interviews${work.sessionId ? `?session=${work.sessionId}` : ""}`;
  const safeMessages = chat.messages;
  // P2.10: one reason per disabled primary action, from the same inputs that
  // disable it.
  const catalogStatus = models.isError
    ? "error"
    : models.data
      ? "ready"
      : catalogWanted
        ? "loading"
        : "idle";
  const questionReady = questionStepComplete({
    mode,
    source,
    question: picked,
    landing,
  });
  const [keyRequired, setKeyRequired] = useState(0);
  const startReason = startBlock({
    busy,
    online,
    question: questionReady,
    catalog: catalogStatus,
    model: Boolean(selectedModel),
    connected,
    keyFailed:
      keyOutcome === "invalidKey" || keyOutcome === "insufficientBalance",
  });
  const sendReason = sendBlock({
    busy,
    online,
    connected,
    answer: Boolean(work.draft.trim()),
  });
  const finishReason = session
    ? finishBlock({
        busy,
        online,
        connected,
        turns: session.transcript.length,
        unsaved: Boolean(work.attempt?.response),
      })
    : null;
  const summary = {
    mode,
    source,
    question: picked,
    landing,
    persona,
    language,
    company: companies.find((item) => item.id === companyId) ?? null,
    role: targetRole,
    model: selectedModel?.label ?? model,
  };
  // P1-6: a home draft is offered as is only when it answers the question
  // and mode chosen now; otherwise it is labelled with its own question.
  const currentQuestionId =
    source === "catalog" && picked && picked.mode === mode
      ? picked.id
      : landingQuestionId(mode);
  const carriedMatches = carried
    ? landingDraftMatches(carried, { mode, questionId: currentQuestionId })
    : false;
  const notices: PkNotice[] = [];
  // A required policy (in a session) comes first, then the draft, then
  // the dismissible practice notice; one shows, the rest fold (SF.12).
  if (session && selectedCompany)
    notices.push({
      id: "practice-company-policy",
      tone: "warning",
      dismissible: false,
      // Name the company: in a session nothing else on screen says whose
      // interview policy this is. FSI/PDI isolate the (source-language)
      // name, as <bdi> does in the inline panel, since a title is a string.
      title: `\u2068${selectedCompany.name}\u2069: ${t("policy")}`,
      body: (
        <PracticePolicy company={selectedCompany} locale={locale} compact />
      ),
    });
  if (handoff && carried)
    notices.push({
      id: "practice-landing-draft",
      tone: "accent",
      dismissible: false,
      attributes: { "data-landing-draft": true },
      title:
        carriedMatches || handoff === "conflict"
          ? t(`handoff.${handoff}`)
          : t("handoff.savedFor", { question: carried.question }),
      body: (
        <div className="space-y-2">
          {handoff === "conflict" && !carriedMatches ? (
            <p>{t("handoff.savedFor", { question: carried.question })}</p>
          ) : null}
          <blockquote
            dir="auto"
            className="whitespace-pre-wrap break-words border-s-2 border-pk-line-strong ps-3 text-pk-ink [unicode-bidi:plaintext]"
          >
            {carried.answer}
          </blockquote>
          {work.attempt ? <p>{t("handoff.pendingAttempt")}</p> : null}
        </div>
      ),
      actions: (
        <>
          <PkButton
            onClick={takeCarried}
            disabled={busy || Boolean(work.attempt)}
          >
            {t(carriedMatches ? "handoff.use" : "handoff.switch")}
          </PkButton>
          <PkButton variant="secondary" onClick={dropCarried} disabled={busy}>
            {t(handoff === "conflict" ? "handoff.keep" : "handoff.discard")}
          </PkButton>
        </>
      ),
    });
  notices.push({
    id: "practice-notice",
    tone: "neutral",
    title: t("wizard.notice"),
    body: noticeLinks.length ? (
      <p className="flex flex-wrap gap-x-4" data-legal-placement="practice">
        {noticeLinks.map((link) => (
          <a
            key={link.href}
            href={link.href}
            className="inline-flex min-h-11 items-center font-medium text-pk-ink underline underline-offset-4 hover:text-pk-accent-text"
          >
            {link.label}
          </a>
        ))}
      </p>
    ) : undefined,
  });
  if (!ready) return <PracticeSkeleton label={t("loading")} />;
  return (
    <div className="space-y-5 pb-6 text-pk-ink" data-practice>
      {started ? (
        <p
          role="status"
          data-practice-started
          className="rounded-pk bg-pk-accent-soft px-3 py-2 text-sm font-medium text-pk-accent-text motion-safe:animate-[pulse_800ms_ease-in-out_2]"
        >
          {t("wizard.started")}
        </p>
      ) : null}
      <PkNoticeArea
        notices={notices}
        clientOnly
        // Required and actionable notices stay open; only the dismissible
        // practice notice folds behind "Show 1 more notice".
        visibleCount={Math.max(
          1,
          notices.filter((notice) => notice.dismissible === false).length,
        )}
        className="min-w-0"
      />
      {!session && firstMessage ? (
        <section className="space-y-2">
          <p
            role="status"
            aria-live="polite"
            className="text-sm font-medium text-pk-accent-text"
            data-practice-handoff-status
          >
            {kept === "shown" ? t("handoff.kept") : ""}
          </p>
          <label
            className="block font-semibold"
            htmlFor="practice-first-message"
          >
            {t("handoff.firstMessage")}
          </label>
          <textarea
            id="practice-first-message"
            className={`${control} min-h-32 py-3`}
            dir="auto"
            maxLength={12000}
            value={work.draft}
            disabled={busy}
            onChange={(event) =>
              persist({
                ...workRef.current,
                draft:
                  connection.current?.sanitize(event.target.value) ??
                  redactInterviewText(event.target.value),
              })
            }
            aria-describedby="practice-first-message-help"
          />
          <p
            id="practice-first-message-help"
            className="text-sm text-pk-ink-muted"
          >
            {t("handoff.firstMessageHelp")}
          </p>
          {handoffBlocked ? (
            <p className="rounded-pk border border-pk-warning p-3 text-sm">
              {t("handoff.storageBlocked")}
            </p>
          ) : null}
        </section>
      ) : null}
      <div
        className={
          !session
            ? "min-w-0 scroll-mt-20 space-y-4 rounded-pk-lg border border-pk-line bg-pk-surface p-5 shadow-pk-sm max-sm:pb-[calc(1.25rem+var(--pk-practice-actions-height,0px))] sm:p-6"
            : "space-y-4"
        }
        data-practice-wizard
      >
        {!session ? (
          <PracticeSetup
            step={step}
            values={summary}
            onStep={setStep}
            locale={locale}
          >
            {step === "question" ? (
              <fieldset
                disabled={busy}
                className="min-w-0 space-y-4"
                {...guideTarget("practice.question")}
              >
                <SetupQuestionStep
                  mode={mode}
                  onMode={changeMode}
                  persona={persona}
                  onPersona={setPersona}
                  source={source}
                  onSource={changeSource}
                  question={picked}
                  onQuestion={pickQuestion}
                  landing={landing}
                  cleared={cleared}
                  jobHref={jobs ? `/${locale}/member/jobs/new` : null}
                  roundsHref={rounds ? `/${locale}/ai-rounds` : null}
                />
                <SetupActions
                  id="practice-to-settings"
                  label={t("setupFlow.next.question")}
                  onPrimary={() => setStep("settings")}
                  block={questionBlock({ busy, complete: questionReady })}
                />
              </fieldset>
            ) : step === "settings" ? (
              <fieldset
                disabled={busy}
                className="min-w-0 space-y-4"
                {...guideTarget("practice.settings")}
              >
                <SetupSettingsStep
                  language={language}
                  onLanguage={setLanguage}
                  companies={companies}
                  companyId={companyId}
                  onCompany={setCompanyId}
                  role={targetRole}
                  onRole={setTargetRole}
                  locale={locale}
                />
                <SetupActions
                  id="practice-to-connect"
                  label={t("setupFlow.next.settings")}
                  onPrimary={() => setStep("connect")}
                  block={busy ? "busy" : null}
                  onBack={() => setStep("question")}
                />
              </fieldset>
            ) : step === "connect" ? (
              <div className="space-y-4" {...guideTarget("practice.model")}>
                <ProviderPicker locale={locale} />
                <ModelCombobox
                  value={model}
                  onChange={setModel}
                  options={models.data?.models}
                  status={catalogStatus}
                  stale={models.data?.stale}
                  onRequestOptions={requestCatalog}
                  onRetry={() => void models.refetch()}
                  locale={locale}
                />
              </div>
            ) : (
              <div className="space-y-3" {...guideTarget("practice.review")}>
                <p className="flex gap-2 rounded-pk bg-pk-sunken p-3 text-sm text-pk-ink-muted">
                  <span aria-hidden>💡</span>
                  {t(`wizard.tips.${new Date().getUTCDate() % 3}`)}
                </p>
                {/* P2.9: the estimate and its assumptions stay in view. */}
                <CostEstimate option={selectedModel} locale={locale} />
                <SetupActions
                  id="practice-start"
                  largePrimary
                  label={t("start")}
                  onPrimary={() => void start()}
                  block={startReason}
                  onBack={() => setStep("connect")}
                />
                <Link
                  href={`/${locale}/search${targetRole ? `?q=${encodeURIComponent(targetRole)}` : ""}`}
                  className="inline-flex min-h-11 items-center text-sm text-pk-accent-text underline underline-offset-4"
                >
                  {t("wizard.browseRelated")}
                </Link>
              </div>
            )}
          </PracticeSetup>
        ) : null}
        {!completed && (
          // The credential leaf never remounts when going Back/Edit/Ready.
          // Prompt 71 P7.3: the guide may ring the key area, never focus, read,
          // fill or press anything inside it.
          <div
            hidden={!session && step !== "connect"}
            data-practice-key-slot
            {...guideTarget("practice.key")}
            {...guideHandsOff()}
          >
            <KeyConnect>
              <InterviewKeyEntry
                ownerId={owner}
                onConnection={onConnection}
                onTestOutcome={setKeyOutcome}
                required={keyRequired}
                disabled={busy}
                keyLink={<OpenRouterKeyLink />}
                testModel={
                  selectedModel
                    ? {
                        id: selectedModel.id,
                        outputLimit: selectedModel.outputLimit,
                      }
                    : null
                }
              />
            </KeyConnect>
          </div>
        )}
        {!session && step === "connect" ? (
          <SetupActions
            id="practice-to-review"
            label={t("wizard.nextReview")}
            onPrimary={() => {
              // Prompt 70 P2-4: Next stays enabled for a missing or failed
              // key; pressing it moves to the field and shows its error, as
              // the support and submit forms do.
              if (startReason === "key" || startReason === "keyFailed") {
                setKeyRequired((value) => value + 1);
                const field = document.getElementById("practice-secret");
                field?.scrollIntoView?.({ block: "center" });
                field?.focus();
                return;
              }
              setStep("review");
            }}
            block={
              startReason === "key" || startReason === "keyFailed"
                ? null
                : startReason
            }
            onBack={() => setStep("settings")}
          />
        ) : null}
      </div>
      {!online && <p role="status">{t("offline")}</p>}
      {error && (
        <section
          role="alert"
          className="space-y-3 rounded-pk-lg border border-pk-warning p-4"
        >
          <p>{t(`errors.${error}`)}</p>
          {error === "signIn" && (
            <Link
              className={pkButtonVariants()}
              href={authFlowHref(locale, PREPKIT_PATHS.signIn, returnPath)}
            >
              {t("signIn")}
            </Link>
          )}
          <PkButton
            variant="secondary"
            disabled={busy || !online}
            onClick={() => void reload()}
          >
            {t("reload")}
          </PkButton>
        </section>
      )}
      <p role="status" aria-live="polite">
        {busy
          ? t(`states.${phase === "streaming" && !heard ? "thinking" : phase}`)
          : session
            ? t(completed ? "finished" : "ready")
            : ""}
      </p>
      {session ? (
        <>
          {jobs && session.session.jobId ? (
            <JobBackLink
              href={`/${locale}/member/jobs/${session.session.jobId}`}
            />
          ) : null}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-semibold">
              {i(`modes.${session.session.mode}`)} ·{" "}
              <bdi>{session.session.model}</bdi>
            </h2>
            <p>
              <span>{t("timer")}: </span>
              <span
                role="timer"
                aria-live="off"
                dir="ltr"
              >{`${Math.floor(elapsed / 60)}:${String(elapsed % 60).padStart(2, "0")}`}</span>
            </p>
          </div>
          <div
            role="log"
            aria-label={t("transcript")}
            aria-live="off"
            aria-busy={phase === "streaming"}
            className="space-y-3"
          >
            {safeMessages.map((message) => (
              <article
                key={message.id}
                className={`rounded-pk-lg border border-pk-line p-4 ${message.role === "user" ? "ms-6 bg-pk-sunken" : "me-6 bg-pk-surface"}`}
              >
                <h3 className="mb-2 text-sm font-semibold">
                  {message.role === "user" ? t("you") : t("interviewer")}
                </h3>
                <div
                  dir="auto"
                  lang={session.session.language}
                  className="whitespace-pre-wrap break-words [unicode-bidi:plaintext]"
                >
                  {message.parts.map((part, index) =>
                    part.type === "text" ? (
                      <span key={`${message.id}-${index}`}>{part.text}</span>
                    ) : null,
                  )}
                </div>
              </article>
            ))}
          </div>
          <div className="sr-only" aria-live="polite" aria-atomic="true">
            {announcement}
          </div>
          {!completed && (
            <section className="space-y-3">
              <label className="block" htmlFor="practice-answer">
                {t("answer")}
              </label>
              <textarea
                id="practice-answer"
                className={`${control} min-h-32 py-3`}
                dir="auto"
                maxLength={12000}
                value={work.draft}
                disabled={busy || Boolean(work.attempt?.response)}
                onChange={(event) =>
                  persist({
                    ...workRef.current,
                    draft:
                      connection.current?.sanitize(event.target.value) ??
                      redactInterviewText(event.target.value),
                  })
                }
                onKeyDown={(event) => {
                  if (
                    event.key === "Enter" &&
                    (event.ctrlKey || event.metaKey) &&
                    !event.nativeEvent.isComposing
                  ) {
                    event.preventDefault();
                    send();
                  }
                }}
                aria-describedby="practice-composer-help"
                aria-keyshortcuts="Control+Enter Meta+Enter"
              />
              <p
                id="practice-composer-help"
                className="text-sm text-pk-ink-muted"
              >
                {t("composerHelp")}
              </p>
              <div className="flex flex-wrap gap-2">
                <PkButton
                  disabled={sendReason !== null}
                  aria-describedby={
                    sendReason ? "practice-send-reason" : undefined
                  }
                  onClick={send}
                  data-practice-primary=""
                >
                  {work.attempt?.response ? t("retrySave") : t("send")}
                </PkButton>
                {(phase === "streaming" || phase === "report") && (
                  <PkButton
                    variant="secondary"
                    onClick={() => {
                      void chat.stop();
                      abort.current?.abort();
                    }}
                  >
                    {t("stop")}
                  </PkButton>
                )}
                {!busy && error === "provider" && (
                  <PkButton
                    variant="secondary"
                    disabled={!online || !connected}
                    onClick={send}
                  >
                    {t("regenerate")}
                  </PkButton>
                )}
                <PkButton
                  variant="secondary"
                  disabled={finishReason !== null}
                  aria-describedby={
                    finishReason
                      ? finishReason === sendReason
                        ? "practice-send-reason"
                        : "practice-finish-reason"
                      : undefined
                  }
                  onClick={() => void finish()}
                >
                  {t("finish")}
                </PkButton>
              </div>
              {sendReason ? (
                <BlockedReason id="practice-send-reason" block={sendReason} />
              ) : null}
              {finishReason && finishReason !== sendReason ? (
                <BlockedReason
                  id="practice-finish-reason"
                  block={finishReason}
                />
              ) : null}
            </section>
          )}
          {session.report && (
            <section aria-label={t("report")} className="space-y-4">
              <h2 className="text-lg font-semibold">{t("report")}</h2>
              <p>{i("feedbackDisclosure")}</p>
              <div className="max-w-full overflow-x-auto">
                <table className="w-full border-collapse text-start text-sm">
                  <caption className="mb-2 text-start font-semibold">
                    {t("reportTable.caption")}
                  </caption>
                  <thead>
                    <tr className="border-b border-pk-line-strong">
                      <th scope="col" className="py-2 pe-4 text-start">
                        {t("reportTable.criterion")}
                      </th>
                      <th scope="col" className="py-2 text-start">
                        {t("reportTable.result")}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {dimensions.map(({ key, name, item }) => {
                      return (
                        <tr key={key} className="border-b border-pk-line">
                          <th
                            scope="row"
                            className="py-2 pe-4 text-start font-medium"
                          >
                            <bdi>{name}</bdi>
                          </th>
                          <td className="py-2">
                            {item.status === "not_assessed"
                              ? i("notAssessed")
                              : t("score", { score: item.score })}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {dimensions.map(({ key, name, item }) => {
                return (
                  <article
                    key={key}
                    className="space-y-2 rounded-pk-lg border border-pk-line p-4"
                  >
                    <h3 className="font-semibold">
                      <bdi>{name}</bdi>:{" "}
                      {item.status === "not_assessed"
                        ? i("notAssessed")
                        : t("score", { score: item.score })}
                    </h3>
                    {item.evidence.map((evidence) => (
                      <blockquote
                        key={`${evidence.turnId}-${evidence.excerpt}`}
                        dir="auto"
                        className="border-s-2 border-pk-line-strong ps-3 whitespace-pre-wrap"
                      >
                        {evidence.excerpt}
                      </blockquote>
                    ))}
                    {item.tips.length > 0 && (
                      <>
                        <h4>{t("tips")}</h4>
                        <ul className="list-disc ps-5">
                          {item.tips.map((tip) => (
                            <li key={tip} dir="auto">
                              {tip}
                            </li>
                          ))}
                        </ul>
                      </>
                    )}
                  </article>
                );
              })}
            </section>
          )}
          {session.report && drills ? (
            <ReportFoot
              locale={locale}
              dimensions={dimensions
                .filter((row) => !row.key.startsWith("job_"))
                .map((row) => ({
                  name: row.name,
                  status: row.item.status,
                  score: row.item.score ?? null,
                }))}
            />
          ) : null}
          {session.report && reportFooter ? reportFooter : null}
          <div className="flex flex-wrap gap-3">
            <PkButton
              variant="secondary"
              onClick={() => exportTranscript(session)}
              disabled={busy}
            >
              {t("export")}
            </PkButton>
            <PkButton
              variant="secondary"
              onClick={newSession}
              disabled={busy || Boolean(work.attempt)}
            >
              {t("newSession")}
            </PkButton>
          </div>
        </>
      ) : null}
      <Link
        className={pkButtonVariants({ variant: "link" })}
        href={`/${locale}/search?q=${encodeURIComponent(selectedCompany?.name ?? targetRole)}`}
      >
        {t("resources")}
      </Link>
    </div>
  );
}

/**
 * Prompt 70 P0-3: the page sends `prepkit.jobs` only while targeted job
 * preparation is on, so the lookup lives in this leaf, which renders only
 * then. A hook in `Practice` itself ran for every member and logged
 * MISSING_MESSAGE whenever the feature was off.
 */
function JobBackLink({ href }: { href: string }) {
  const t = useTranslations("prepkit.jobs.practice");
  return (
    <Link
      href={href}
      className="inline-flex min-h-11 items-center text-sm font-medium text-pk-accent-text underline underline-offset-4"
      data-practice-job-link
    >
      {t("back")}
    </Link>
  );
}
