"use client";

// Prompt 71 P7.2: the live guide's cards (ported from Pulsy `components/guide/guide-cards.tsx`): the step card, the
// away card, the done card and the stopped note. They draw what they are given; every rule is the engine's.
// `shadow-sm` at most, `rounded-md` buttons, no motion, logical properties only.
import { CircleCheck, CirclePause, ExternalLink, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { type CSSProperties, type ReactNode, forwardRef, useId } from "react";

import { PkButton } from "@/components/prepkit/button";
import { parseGuideText } from "@/lib/prepkit/guide/text";
import type { LiveGuideButtons } from "@/lib/prepkit/guide/types";
import { cn } from "@/lib/utils";

/** A step's sentence: plain runs and the names of controls, each as a chip isolated from the sentence's direction. */
export function GuideSentence({ text }: { text: string }) {
  return (
    <>
      {parseGuideText(text).map((part, index) =>
        part.kind === "text" ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: the parts of one fixed sentence never reorder.
          <span key={index}>{part.text}</span>
        ) : (
          <bdi
            // biome-ignore lint/suspicious/noArrayIndexKey: as above.
            key={index}
            className="mx-0.5 inline-block rounded-pk border border-pk-line bg-pk-sunken px-1.5 font-medium text-pk-ink"
            data-guide-chip
          >
            {part.text}
          </bdi>
        ),
      )}
    </>
  );
}

const CARD =
  "pk-root pointer-events-auto grid w-[min(22rem,calc(100vw-1rem))] gap-2 rounded-pk-lg border border-pk-line bg-pk-surface p-4 text-pk-ink shadow-pk-sm outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pk-focus";
const LINK =
  "inline-flex min-h-11 items-center gap-1 text-sm text-pk-accent-text underline underline-offset-4";

/** Every card is `position: fixed` over the viewport: it never takes room in a dialog's flow. */
export type GuideCardMode = "floating" | "sheet-top" | "sheet-bottom";

function cardClass(mode: GuideCardMode, placed: boolean): string {
  return cn(
    CARD,
    mode === "floating" && "fixed",
    mode === "sheet-top" &&
      "fixed inset-x-0 top-0 w-full rounded-none border-x-0 border-t-0 pt-[max(1rem,env(safe-area-inset-top))]",
    mode === "sheet-bottom" &&
      "fixed inset-x-0 bottom-0 w-full rounded-none border-x-0 border-b-0 pb-[max(1rem,env(safe-area-inset-bottom))]",
    !placed && "invisible",
  );
}

function CardHead({ count, onStop }: { count: ReactNode; onStop: () => void }) {
  const t = useTranslations("prepkit.guide");
  return (
    <div className="-mt-2 -me-2 flex items-center justify-between gap-2">
      <p className="text-xs font-medium text-pk-ink-muted" data-guide-count>
        {count}
      </p>
      <PkButton
        type="button"
        variant="ghost"
        size="icon"
        aria-label={t("live.stop")}
        onClick={onStop}
        data-guide-stop
      >
        <X aria-hidden />
      </PkButton>
    </div>
  );
}

export interface GuideStepCardProps {
  stepId?: string;
  n: number;
  total: number;
  title: string;
  /** The sentence, controls marked `<ui>…</ui>`. */
  text: string;
  commit: boolean;
  buttons: LiveGuideButtons;
  alreadyDone?: number;
  onReviewPast?: () => void;
  fullGuideHref?: string | null;
  onNext: () => void;
  onDo: () => void;
  doDisabled?: boolean;
  onBack: () => void;
  onSkip: () => void;
  onLater: () => void;
  onStop: () => void;
  style?: CSSProperties;
  mode: GuideCardMode;
  placed: boolean;
  dir: "ltr" | "rtl";
}

/** The step card: a non-modal dialog named by its title. Its buttons are its step kind's (`liveGuideButtonsOf`). */
export const GuideStepCard = forwardRef<HTMLDivElement, GuideStepCardProps>(
  function GuideStepCard(
    {
      stepId,
      n,
      total,
      title,
      text,
      commit,
      buttons,
      alreadyDone = 0,
      onReviewPast,
      fullGuideHref,
      onNext,
      onDo,
      doDisabled = false,
      onBack,
      onSkip,
      onLater,
      onStop,
      style,
      mode,
      placed,
      dir,
    },
    ref,
  ) {
    const t = useTranslations("prepkit.guide");
    const titleId = useId();
    const textId = useId();
    const forward = buttons.forward;
    return (
      <div
        ref={ref}
        role="dialog"
        aria-modal="false"
        aria-labelledby={titleId}
        aria-describedby={textId}
        tabIndex={-1}
        style={style}
        dir={dir}
        className={cardClass(mode, placed)}
        data-guide-card="step"
        data-step={n}
        data-guide-step={stepId}
        data-mode={mode}
        data-commit={commit || undefined}
      >
        <CardHead count={t("live.stepCount", { n, total })} onStop={onStop} />
        {alreadyDone > 0 ? (
          <p
            className="flex flex-wrap items-center gap-x-2 text-xs text-pk-ink-muted"
            data-guide-already-done
          >
            <span>{t("live.alreadyDone", { count: alreadyDone })}</span>
            {onReviewPast ? (
              <button
                type="button"
                className={LINK}
                onClick={onReviewPast}
                data-guide-review-past
              >
                {t("live.reviewPast")}
              </button>
            ) : null}
          </p>
        ) : null}
        <h2 id={titleId} className="text-base font-semibold">
          {title}
        </h2>
        <p id={textId} className="text-sm leading-6">
          <GuideSentence text={text} />
        </p>
        {commit ? (
          <p className="text-sm text-pk-ink-muted" data-guide-commit-line>
            {t("live.commitWait")}
          </p>
        ) : null}
        {fullGuideHref ? (
          <p>
            <a
              href={fullGuideHref}
              target="_blank"
              rel="noopener noreferrer"
              className={LINK}
              data-guide-full
            >
              {t("live.readFull")}
              <ExternalLink aria-hidden className="size-4 rtl:-scale-x-100" />
              <span className="sr-only">{t("live.newTab")}</span>
            </a>
          </p>
        ) : null}
        <div className="flex flex-wrap items-center gap-2 pt-1">
          {buttons.back ? (
            <PkButton
              type="button"
              variant="ghost"
              onClick={onBack}
              data-guide-back
            >
              {t("live.back")}
            </PkButton>
          ) : null}
          <span className="flex-1" />
          {buttons.skip ? (
            <PkButton
              type="button"
              variant="outline"
              onClick={onSkip}
              data-guide-skip
            >
              {t("live.skip")}
            </PkButton>
          ) : null}
          {buttons.later ? (
            <PkButton
              type="button"
              variant="outline"
              onClick={onLater}
              data-guide-later
            >
              {t("live.later")}
            </PkButton>
          ) : null}
          {forward === "do" ? (
            <PkButton
              type="button"
              onClick={onDo}
              disabled={doDisabled}
              data-guide-do
            >
              {t("live.doIt")}
            </PkButton>
          ) : forward ? (
            <PkButton type="button" onClick={onNext} data-guide-next>
              {forward === "finish" ? t("live.finish") : t("live.next")}
            </PkButton>
          ) : null}
        </div>
      </div>
    );
  },
);

export interface GuideAwayCardProps {
  n: number;
  total: number;
  title: string;
  /** The away sentence, controls marked `<ui>…</ui>`. */
  sentence: string;
  away: "elsewhere" | "missing" | "loop";
  action?:
    | { kind: "go"; to: string }
    | { kind: "back"; step: number; to: string | null }
    | null;
  onBackToStep: (step: number) => void;
  onGo: (to: string) => void;
  onStop: () => void;
  style?: CSSProperties;
  placed: boolean;
  dir: "ltr" | "rtl";
}

/** The away card: the step is not on this screen, its part did not come, or the guide went in circles. */
export const GuideAwayCard = forwardRef<HTMLDivElement, GuideAwayCardProps>(
  function GuideAwayCard(
    {
      n,
      total,
      title,
      sentence,
      away,
      action,
      onBackToStep,
      onGo,
      onStop,
      style,
      placed,
      dir,
    },
    ref,
  ) {
    const t = useTranslations("prepkit.guide");
    const titleId = useId();
    const textId = useId();
    return (
      <div
        ref={ref}
        role="dialog"
        aria-modal="false"
        aria-labelledby={titleId}
        aria-describedby={textId}
        tabIndex={-1}
        style={style}
        dir={dir}
        className={cardClass("floating", placed)}
        data-guide-card="away"
        data-step={n}
        data-away={away}
      >
        <CardHead count={t("live.stepCount", { n, total })} onStop={onStop} />
        <h2 id={titleId} className="text-base font-semibold">
          {title}
        </h2>
        <p id={textId} className="text-sm leading-6">
          <GuideSentence text={sentence} />
        </p>
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <PkButton
            type="button"
            variant="ghost"
            onClick={onStop}
            data-guide-stop-text
          >
            {t("live.stop")}
          </PkButton>
          <span className="flex-1" />
          {action?.kind === "go" ? (
            <PkButton
              type="button"
              onClick={() => onGo(action.to)}
              data-guide-take-me
            >
              {t("live.takeMe")}
            </PkButton>
          ) : action?.kind === "back" ? (
            <PkButton
              type="button"
              onClick={() => onBackToStep(action.step)}
              data-guide-back-to-step
            >
              {t("live.backToStep", { m: action.step + 1 })}
            </PkButton>
          ) : null}
        </div>
      </div>
    );
  },
);

export interface GuideDoneCardProps {
  title: string;
  result?: string | null;
  /** The paused end: not done; how many steps were done, where it continues, whether this run wrote. */
  paused?: { done: number; total: number; at: number; wrote: boolean } | null;
  onContinue?: () => void;
  next?: { title: string; onStart: () => void } | null;
  onClose: () => void;
  dir: "ltr" | "rtl";
}

/** The end card, where the launcher stands: done (with the next guide) or paused (with a truthful count). */
export const GuideDoneCard = forwardRef<HTMLDivElement, GuideDoneCardProps>(
  function GuideDoneCard(
    { title, result, paused, onContinue, next, onClose, dir },
    ref,
  ) {
    const t = useTranslations("prepkit.guide");
    const titleId = useId();
    const labelId = useId();
    const nextId = useId();
    return (
      <div
        ref={ref}
        role="dialog"
        aria-modal="false"
        aria-labelledby={titleId}
        aria-describedby={labelId}
        tabIndex={-1}
        dir={dir}
        className={cn(CARD, "pk-guide-end fixed")}
        data-guide-card="done"
        data-guide-paused={paused ? "" : undefined}
      >
        <div className="flex items-center gap-2">
          {paused ? (
            <CirclePause aria-hidden className="size-5 text-pk-ink-muted" />
          ) : (
            <CircleCheck aria-hidden className="size-5 text-pk-success" />
          )}
          <h2 id={titleId} className="text-base font-semibold">
            {paused ? t("live.pausedTitle") : t("live.doneTitle")}
          </h2>
        </div>
        <span id={labelId} className="sr-only">
          {paused
            ? t("live.pausedLabel", { title })
            : t("live.doneLabel", { title })}
        </span>
        {paused ? (
          <p className="text-sm" data-guide-paused-text>
            {t("live.pausedCount", { done: paused.done, total: paused.total })}{" "}
            {paused.wrote ? t("live.pausedRest") : t("live.pausedNothing")}
          </p>
        ) : result ? (
          <p className="text-sm leading-6">
            <GuideSentence text={result} />
          </p>
        ) : null}
        {next && !paused ? (
          <p
            id={nextId}
            className="truncate text-sm text-pk-ink-muted"
            data-guide-next-title
          >
            {next.title}
          </p>
        ) : null}
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <PkButton
            type="button"
            variant="ghost"
            onClick={onClose}
            data-guide-close
          >
            {t("live.close")}
          </PkButton>
          <span className="flex-1" />
          {paused && onContinue ? (
            <PkButton type="button" onClick={onContinue} data-guide-continue>
              {t("live.continueFrom", { n: paused.at + 1 })}
            </PkButton>
          ) : null}
          {next && !paused ? (
            <PkButton
              type="button"
              onClick={next.onStart}
              aria-describedby={nextId}
              data-guide-next-guide
            >
              {t("live.doneNextShort")}
            </PkButton>
          ) : null}
        </div>
      </div>
    );
  },
);

export interface GuideStoppedNoteProps {
  title: string;
  /** The step it stopped at, from 0; `null` when there is nothing to continue. */
  at: number | null;
  onContinue: () => void;
  onClose: () => void;
  dir: "ltr" | "rtl";
}

/** After a stop: one polite sentence and "Continue from step n" (PrepKit has no action toast; this replaces Pulsy's). */
export function GuideStoppedNote({
  title,
  at,
  onContinue,
  onClose,
  dir,
}: GuideStoppedNoteProps) {
  const t = useTranslations("prepkit.guide");
  return (
    <div
      role="status"
      dir={dir}
      className={cn(CARD, "pk-guide-end fixed")}
      data-guide-card="stopped"
    >
      <p className="text-sm">{t("live.stoppedToast", { title })}</p>
      <div className="flex flex-wrap items-center gap-2">
        <PkButton
          type="button"
          variant="ghost"
          onClick={onClose}
          data-guide-close
        >
          {t("live.close")}
        </PkButton>
        <span className="flex-1" />
        {at !== null ? (
          <PkButton
            type="button"
            variant="secondary"
            onClick={onContinue}
            data-guide-continue
          >
            {t("live.continueFrom", { n: at + 1 })}
          </PkButton>
        ) : null}
      </div>
    </div>
  );
}
