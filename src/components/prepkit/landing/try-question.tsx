"use client";

import { useRouter } from "next/navigation";
import {
  type FormEvent,
  type ReactNode,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";

import type { Locale } from "@/lib/i18n/config";
import {
  containsSecretShape,
  saveAnonymousHandoff,
} from "@/lib/prepkit/anonymous-state";
import {
  LANDING_DRAFT_MAX_CHARS,
  type LandingPracticeDraft,
  isLandingPracticeDraft,
  landingQuestionId,
} from "@/lib/prepkit/landing";
import type { LandingSignal } from "@/lib/prepkit/landing-check";
import type { InterviewMode } from "@/lib/prepkit/sign-in-intent";

import {
  LazySignInDialog,
  preloadSignInDialog,
} from "../account/lazy-sign-in-dialog";
import type { SignInDialogCopy } from "../account/sign-in-dialog";
import type { SocialSignInConfig } from "../account/social-sign-in-buttons";
import { PkButton, pkButtonVariants } from "../button";
import { useMemberMode } from "../detail/use-member";
import { FieldError } from "../form-validation";
import { ClientButton } from "../hydration";
import { startRouteProgress } from "../route-progress";
import { PkTag } from "../tag";
import { AnswerCheck, type AnswerCheckLabels } from "./answer-check";

// The cue tables are the only sizeable part of the check, so they load on
// first focus or first check rather than with the home page.
const loadCheck = () => import("@/lib/prepkit/landing-check");

export type TryQuestionLabels = {
  label: string;
  placeholder: string;
  submit: string;
  required: string;
  saveFailed: string;
  secret: string;
  continue: string;
  /** Visitor-only reassurance; members get no note (P1-3). */
  note?: string | null;
  /** Prompt 70 P1-2: the member's submit label, used after hydration. */
  submitMember?: string;
};

export type TryQuestionCheck = AnswerCheckLabels & {
  /** "Check my answer", then "Check again" once a result is showing. */
  submit: string;
  again: string;
  /** Under the result: what the full AI feedback adds and what it needs. */
  next: string;
  /** Prompt 70 P1-2: the member's version, used after hydration. */
  nextMember?: string;
};

export type TryQuestionSample = {
  /** Button text, after the visible "Sample" tag. */
  open: string;
  tag: string;
  /** The server-rendered sample report for this mode. */
  report: ReactNode;
};

/**
 * "Try this question" before an account exists. The answer is kept only in
 * this browser (the key-free anonymous handoff, which refuses anything
 * shaped like a provider key) and nothing is sent anywhere. Submitting opens
 * the sign-in dialog; after sign-in the practice page shows the question and
 * this answer as the member's first message, through the normal
 * reserve-and-complete flow. A signed-in member goes straight there.
 *
 * With `check`, the primary action is an instant quick check that runs here
 * (`landing-check.ts`): it quotes the visitor's own sentences for what it
 * found, sends nothing, and needs no account or key. "Continue to practice"
 * then becomes the primary action for the full AI feedback.
 *
 * When storage is blocked the answer stays in the textarea and in page
 * memory; the visitor is told it may not survive sign-in and can still
 * continue in this tab. "See a sample report" opens a prewritten,
 * server-rendered sample and never touches the draft.
 */
export function TryQuestion({
  locale,
  mode,
  question,
  labels,
  practicePath,
  signInHref,
  dialog,
  social,
  sample,
  check,
}: {
  locale: Locale;
  mode: InterviewMode;
  question: string;
  labels: TryQuestionLabels;
  /**
   * Prompt 70 P1-2: unused. The landing HTML is the same for every visitor;
   * the session decides after hydration.
   */
  signedIn?: unknown;
  /** Locale-prefixed practice path with the mode and draft flag. */
  practicePath: string;
  signInHref: string;
  dialog: SignInDialogCopy;
  social?: SocialSignInConfig | null;
  sample?: TryQuestionSample;
  check?: TryQuestionCheck;
}) {
  const id = useId();
  const router = useRouter();
  const signedIn = useMemberMode() === "member";
  const field = useRef<HTMLTextAreaElement>(null);
  const [answer, setAnswer] = useState("");
  const [problem, setProblem] = useState<
    "required" | "saveFailed" | "secret" | null
  >(null);
  const [open, setOpen] = useState(false);
  const [showSample, setShowSample] = useState(false);
  const [signals, setSignals] = useState<LandingSignal[] | null>(null);
  const resultHeading = useRef<HTMLHeadingElement>(null);
  // P0-4: the sign-in dialog is a lazy chunk. Until it arrives the submit
  // stays busy, so a second click is never needed and never lost.
  const [dialogReady, setDialogReady] = useState(false);
  const [navigating, setNavigating] = useState(false);

  // Text typed before hydration lives only in the DOM; adopt it so the
  // first render after hydration does not wipe it.
  useEffect(() => {
    const typed = field.current?.value ?? "";
    if (typed) setAnswer(typed);
  }, []);

  const warmDialog = () => {
    if (signedIn || dialogReady) return;
    preloadSignInDialog().then(
      () => setDialogReady(true),
      // A failed chunk still opens through the dialog's own retry path.
      () => setDialogReady(true),
    );
  };

  const proceed = () => {
    if (signedIn) {
      setNavigating(true);
      startRouteProgress();
      router.push(practicePath);
      return;
    }
    warmDialog();
    setOpen(true);
  };

  const runCheck = async () => {
    if (!check) return;
    const value = answer.trim();
    if (!value) {
      setProblem("required");
      field.current?.focus();
      return;
    }
    if (containsSecretShape(value)) {
      setProblem("secret");
      field.current?.focus();
      return;
    }
    setProblem(null);
    const { checkLandingAnswer } = await loadCheck();
    const result = checkLandingAnswer({ mode, answer: value, locale });
    setSignals(result.signals);
    // Move focus to the result heading so keyboard and screen reader users
    // land on what just appeared.
    requestAnimationFrame(() => resultHeading.current?.focus());
  };

  const handoff = () => {
    const value = answer.trim();
    if (!value) {
      setProblem("required");
      field.current?.focus();
      return;
    }
    const draft: LandingPracticeDraft = {
      mode,
      questionId: landingQuestionId(mode),
      question,
      answer: value,
    };
    const saved = isLandingPracticeDraft(draft)
      ? saveAnonymousHandoff("interviewDraft", draft)
      : "refused";
    if (saved === "refused") {
      setProblem("secret");
      field.current?.focus();
      return;
    }
    if (saved !== "saved") {
      // Storage is blocked: say so, keep the text, and let the visitor
      // continue in this tab instead of hitting a dead end.
      setProblem("saveFailed");
      field.current?.focus();
      return;
    }
    setProblem(null);
    proceed();
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (check) void runCheck();
    else handoff();
  };

  return (
    <form noValidate onSubmit={submit} className="flex flex-col gap-3">
      <label
        htmlFor={`${id}-answer`}
        className="text-sm font-medium text-pk-ink"
      >
        {labels.label}
      </label>
      <textarea
        ref={field}
        id={`${id}-answer`}
        rows={4}
        maxLength={LANDING_DRAFT_MAX_CHARS}
        value={answer}
        onChange={(event) => {
          setAnswer(event.target.value);
          if (problem) setProblem(null);
          // A result describes the text it checked; editing retires it.
          if (signals) setSignals(null);
        }}
        onFocus={() => {
          warmDialog();
          if (check) void loadCheck().catch(() => undefined);
        }}
        placeholder={labels.placeholder}
        aria-invalid={problem ? true : undefined}
        aria-describedby={
          [
            labels.note && !signedIn ? `${id}-note` : null,
            problem ? `${id}-error` : null,
          ]
            .filter(Boolean)
            .join(" ") || undefined
        }
        className="w-full resize-y rounded-pk border border-pk-line-strong bg-pk-canvas px-3 py-2.5 text-base leading-relaxed text-pk-ink placeholder:text-pk-ink-muted aria-[invalid=true]:border-pk-danger"
      />
      {/* P1-4: the shared reserved line, so "Write an answer first." never
          pushes the actions down. Focus moves to the field, which reads the
          message through aria-describedby. */}
      <FieldError
        id={`${id}-error`}
        message={problem ? labels[problem] : null}
        className="-mt-1"
      />
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
        {check ? (
          <ClientButton
            type="submit"
            className={pkButtonVariants({
              size: "lg",
              variant: signals ? "outline" : "primary",
              className: "shrink-0 whitespace-nowrap",
            })}
          >
            {signals ? check.again : check.submit}
          </ClientButton>
        ) : null}
        <ClientButton
          type={check ? "button" : "submit"}
          onClick={check ? handoff : undefined}
          busy={navigating || (open && !signedIn && !dialogReady)}
          className={pkButtonVariants({
            size: "lg",
            variant: check && !signals ? "outline" : "primary",
            className: "shrink-0 whitespace-nowrap",
          })}
        >
          {signedIn ? (labels.submitMember ?? labels.submit) : labels.submit}
        </ClientButton>
        {sample ? (
          <ClientButton
            className={pkButtonVariants({
              size: "lg",
              variant: "outline",
              className: "shrink-0 gap-2 whitespace-nowrap",
            })}
            aria-expanded={showSample}
            aria-controls={`${id}-sample`}
            onClick={() => {
              const next = !showSample;
              setShowSample(next);
            }}
          >
            <PkTag tone="warning">{sample.tag}</PkTag>
            {sample.open}
          </ClientButton>
        ) : null}
        {problem === "saveFailed" ? (
          <PkButton
            type="button"
            variant="outline"
            className="shrink-0"
            onClick={proceed}
          >
            {labels.continue}
          </PkButton>
        ) : null}
        {labels.note && !signedIn ? (
          <p
            id={`${id}-note`}
            className="text-xs text-pk-ink-muted sm:basis-full"
          >
            {labels.note}
          </p>
        ) : null}
      </div>
      {check && signals ? (
        <AnswerCheck
          id={`${id}-check`}
          labels={check}
          signals={signals}
          headingRef={resultHeading}
        >
          <p className="text-sm text-pk-ink-muted">
            {signedIn ? (check.nextMember ?? check.next) : check.next}
          </p>
        </AnswerCheck>
      ) : null}
      {sample ? (
        <div id={`${id}-sample`} hidden={!showSample}>
          {sample.report}
        </div>
      ) : null}
      {signedIn || !open ? null : (
        <LazySignInDialog
          open
          onOpenChange={setOpen}
          locale={locale}
          next={practicePath}
          copy={dialog}
          fullPageHref={signInHref}
          social={social}
        />
      )}
    </form>
  );
}
