"use client";

import { PkButton } from "@/components/prepkit/button";
import type { Locale } from "@/lib/i18n/config";
import { localeConfigs } from "@/lib/i18n/config";
import type { InterviewSettings } from "@/lib/prepkit/interview";
import type { PracticeCompany } from "@/lib/prepkit/interview-ui";
import {
  PRACTICE_SETUP_STEPS,
  type PracticeBlock,
  type PracticeQuestionSource,
  type PracticeSetupStep,
} from "@/lib/prepkit/practice-setup";
import type { PracticeQuestion } from "@/lib/prepkit/question-modes";
import { cn } from "@/lib/utils";
import { Check } from "lucide-react";
import { useTranslations } from "next-intl";
import { type ReactNode, useEffect, useRef } from "react";
import { PracticePolicy } from "./policy-panel";

/**
 * P2.10: visible text that explains a disabled primary action. The control
 * points at it with `aria-describedby`; nothing is conveyed by color alone.
 */
export function BlockedReason({
  id,
  block,
}: {
  id: string;
  block: PracticeBlock;
}) {
  const t = useTranslations("prepkit.practice");
  return (
    <p
      id={id}
      className="text-sm text-pk-ink-muted"
      data-practice-block={block}
    >
      {t(`setupFlow.blocked.${block}`)}
    </p>
  );
}

/** Back plus the single primary action of a step, with its disabled reason. */
export function SetupActions({
  id,
  label,
  onPrimary,
  block,
  onBack,
  largePrimary = false,
}: {
  id: string;
  label: string;
  onPrimary: () => void;
  block: PracticeBlock | null;
  onBack?: () => void;
  largePrimary?: boolean;
}) {
  const t = useTranslations("prepkit.practice");
  const reason = `${id}-reason`;
  const bar = useRef<HTMLDivElement>(null);
  // P2-15: on phones the bar is fixed above the member tab bar. It
  // publishes its height as `--pk-practice-actions-height` on the wizard,
  // whose bottom padding uses it, so the bar never covers step content.
  useEffect(() => {
    const node = bar.current;
    const host = node?.closest<HTMLElement>("[data-practice-wizard]");
    if (!node || !host) return;
    const publish = () =>
      host.style.setProperty(
        "--pk-practice-actions-height",
        `${node.offsetHeight}px`,
      );
    publish();
    const observer =
      typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(publish);
    observer?.observe(node);
    return () => {
      observer?.disconnect();
      host.style.removeProperty("--pk-practice-actions-height");
    };
  }, []);
  return (
    <div
      ref={bar}
      className="z-20 space-y-3 max-sm:fixed max-sm:inset-x-0 max-sm:bottom-[var(--pk-sticky-bottom)] max-sm:border-t max-sm:border-pk-line max-sm:bg-pk-surface max-sm:px-4 max-sm:py-3 max-sm:shadow-pk-md"
      data-practice-actions
    >
      {block ? <BlockedReason id={reason} block={block} /> : null}
      <div className="flex items-center justify-between gap-3">
        {onBack ? (
          <PkButton variant="secondary" onClick={onBack}>
            {t("setupFlow.back")}
          </PkButton>
        ) : null}
        <PkButton
          size={largePrimary ? "xl" : "md"}
          disabled={block !== null}
          aria-describedby={block ? reason : undefined}
          onClick={onPrimary}
          className={cn("ms-auto min-w-36", largePrimary && "flex-1")}
          data-practice-primary=""
        >
          {label}
        </PkButton>
      </div>
    </div>
  );
}

export type SetupSummaryValues = {
  mode: InterviewSettings["mode"];
  source: PracticeQuestionSource;
  question: PracticeQuestion | null;
  landing: { question: string } | null;
  persona: InterviewSettings["persona"];
  language: Locale;
  company: PracticeCompany | null;
  role: string;
  model: string;
};

/** Every summary line returns to the step that owns that choice. */
function SetupSummary({
  values,
  onEdit,
  locale,
}: {
  values: SetupSummaryValues;
  onEdit: (step: PracticeSetupStep) => void;
  locale: Locale;
}) {
  const t = useTranslations("prepkit.practice");
  const i = useTranslations("prepkit.interview");
  const question =
    values.source === "catalog" && values.question
      ? values.question.title
      : values.source === "landing" && values.landing
        ? values.landing.question
        : t("setupFlow.interviewerAsks");
  const rows: { label: string; value: ReactNode; step: PracticeSetupStep }[] = [
    {
      label: t("mode"),
      value: <>🧠 {i(`modes.${values.mode}`)}</>,
      step: "question",
    },
    {
      label: t("persona"),
      value: (
        <>
          {values.persona === "supportive"
            ? "🙂"
            : values.persona === "challenging"
              ? "😤"
              : "😐"}{" "}
          {i(`personas.${values.persona}`)}
        </>
      ),
      step: "question",
    },
    {
      label: t("setupFlow.questionLabel"),
      value: (
        <bdi lang={values.source === "catalog" ? "en" : undefined} dir="auto">
          {question}
        </bdi>
      ),
      step: "question",
    },
    {
      label: t("company"),
      value: values.company ? (
        <>
          <bdi>{values.company.name}</bdi>
          {/* P1-9: the compact policy summary on Review. */}
          <PracticePolicy
            company={values.company}
            locale={locale}
            compact
            className="mt-1 font-normal"
          />
        </>
      ) : (
        t("wizard.noCompany")
      ),
      step: "settings",
    },
    {
      label: t("role"),
      value: <bdi dir="auto">{values.role || t("setupFlow.none")}</bdi>,
      step: "settings",
    },
    {
      label: t("language"),
      value: localeConfigs[values.language].name,
      step: "settings",
    },
    { label: t("model"), value: <bdi>{values.model}</bdi>, step: "connect" },
  ];
  return (
    <section
      aria-labelledby="practice-setup-summary"
      className="space-y-3 rounded-pk-lg border border-pk-accent/30 bg-pk-accent-soft p-4 text-sm"
      data-practice-summary
    >
      <h4 id="practice-setup-summary" className="font-semibold">
        {t("setupFlow.summaryTitle")}
      </h4>
      <p className="text-pk-ink-muted">{t("wizard.summaryIntro")}</p>
      <dl className="space-y-1">
        {rows.map((row) => (
          <div key={row.label} className="min-w-0 py-2">
            <dt className="text-xs text-pk-ink-muted">{row.label}</dt>
            <dd className="flex min-w-0 items-center gap-3">
              <span className="min-w-0 flex-1 break-words font-medium">
                {row.value}
              </span>
              <PkButton
                variant="link"
                className="shrink-0"
                aria-label={t("wizard.editLine", { label: row.label })}
                onClick={() => onEdit(row.step)}
              >
                {t("setupFlow.edit")}
              </PkButton>
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/**
 * Pick interview -> Personalize -> Connect AI -> Review. An ordered
 * stepper marks the current step with `aria-current="step"` and states each
 * step in text. Each step has a heading that receives focus when the member
 * moves between steps (not on first render or restore).
 */
export function PracticeSetup({
  step,
  values,
  onStep,
  locale,
  children,
}: {
  step: PracticeSetupStep;
  values: SetupSummaryValues;
  onStep: (step: PracticeSetupStep) => void;
  locale: Locale;
  children: ReactNode;
}) {
  const t = useTranslations("prepkit.practice");
  const root = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const shown = useRef<PracticeSetupStep | null>(null);
  useEffect(() => {
    // P1-8: Next, Back and Edit bring the wizard top into view and move
    // focus to the new step heading (not on first render or restore).
    if (shown.current !== null && shown.current !== step) {
      const reduce = window.matchMedia?.(
        "(prefers-reduced-motion: reduce)",
      ).matches;
      root.current
        ?.closest<HTMLElement>("[data-practice-wizard]")
        ?.scrollIntoView?.({
          block: "start",
          behavior: reduce ? "auto" : "smooth",
        });
      heading.current?.focus({ preventScroll: true });
    }
    shown.current = step;
  }, [step]);
  const current = PRACTICE_SETUP_STEPS.indexOf(step);
  const total = PRACTICE_SETUP_STEPS.length;
  return (
    <div ref={root} className="space-y-5" data-practice-setup>
      <h2 className="sr-only">{t("setup")}</h2>
      {/* P1-16: progress counts completed steps, so step 1 shows 0%. */}
      <div
        aria-hidden
        className="h-1.5 overflow-hidden rounded-full bg-pk-sunken"
      >
        <div
          className="h-full rounded-full bg-pk-accent motion-safe:transition-[width] motion-safe:duration-150"
          data-practice-progress={Math.round((current / total) * 100)}
          style={{ width: `${(current / total) * 100}%` }}
        />
      </div>
      <p className="sr-only" aria-live="polite" data-practice-step-announcement>
        {t(`setupFlow.steps.${step}`)}
      </p>
      {/* P2-15: phones get one compact line instead of the stepper. */}
      <p
        className="text-sm font-semibold text-pk-ink sm:hidden"
        data-practice-step-compact
      >
        {t("setupFlow.compact", {
          step: current + 1,
          total,
          name: t(`setupFlow.steps.${step}`),
        })}
      </p>
      <ol
        aria-label={t("setupFlow.stepsLabel")}
        className="hidden gap-3 sm:grid sm:grid-cols-4"
      >
        {PRACTICE_SETUP_STEPS.map((name, index) => {
          const state =
            index < current
              ? "done"
              : index === current
                ? "current"
                : "upcoming";
          return (
            <li
              key={name}
              aria-current={state === "current" ? "step" : undefined}
              data-state={state}
              className="min-w-0"
            >
              <button
                type="button"
                onClick={() => onStep(name)}
                disabled={index > current}
                aria-label={t(`setupFlow.steps.${name}`)}
                className={cn(
                  "flex min-h-11 w-full items-center gap-3 rounded-pk border px-3 py-2 text-start transition-colors duration-150 ease-out motion-reduce:transition-none disabled:cursor-default sm:min-h-16 sm:flex-col sm:justify-center sm:gap-2 sm:text-center",
                  state === "current"
                    ? "border-pk-accent bg-pk-accent-soft text-pk-ink"
                    : "border-pk-line bg-pk-surface text-pk-ink-muted enabled:hover:border-pk-line-strong enabled:hover:text-pk-ink",
                )}
              >
                <span
                  aria-hidden
                  className={cn(
                    "flex size-7 shrink-0 items-center justify-center rounded-full border text-sm font-semibold",
                    state === "upcoming" &&
                      "border-pk-line-strong text-pk-ink-muted",
                    state === "current" &&
                      "border-pk-accent bg-pk-accent text-pk-accent-ink",
                    state === "done" &&
                      "border-pk-accent bg-pk-accent-soft text-pk-accent-text",
                  )}
                >
                  {state === "done" ? <Check className="size-4" /> : index + 1}
                </span>
                <span className="min-w-0">
                  <span className="block break-words text-sm font-medium">
                    {t(`setupFlow.steps.${name}`)}
                  </span>
                  <span className="sr-only">
                    {t(`setupFlow.status.${state}`)}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ol>
      <div
        className="min-w-0 space-y-5 border-t border-pk-line pt-5"
        data-practice-step={step}
      >
        <h3
          ref={heading}
          tabIndex={-1}
          className="text-lg font-semibold text-pk-ink"
        >
          {t(`setupFlow.steps.${step}`)}
        </h3>
        {step === "review" ? (
          <SetupSummary values={values} onEdit={onStep} locale={locale} />
        ) : null}
        {children}
      </div>
    </div>
  );
}
