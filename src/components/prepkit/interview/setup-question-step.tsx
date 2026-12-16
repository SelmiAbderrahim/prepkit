"use client";

import { PkDisclosure, PkRadio } from "@/components/prepkit/choice";
import { pkControlClass } from "@/components/prepkit/field";
import {
  INTERVIEW_MODES,
  type InterviewSettings,
} from "@/lib/prepkit/interview";
import type { PracticeQuestionSource } from "@/lib/prepkit/practice-setup";
import type { PracticeQuestion } from "@/lib/prepkit/question-modes";
import { Code2, MessagesSquare, Network, Sparkles } from "lucide-react";
import { useTranslations } from "next-intl";
import { ChoiceGroup } from "./choice-group";
import { SetupQuestionPicker } from "./setup-question-picker";

export const practiceControl = pkControlClass;

/** A fourth question source: questions written for one job post. */
function JobSourceCard({ href }: { href: string }) {
  const t = useTranslations("prepkit.jobs.entry");
  return (
    <div
      className="min-w-0 space-y-1 rounded-pk border border-pk-line px-3 py-3"
      data-practice-source="job"
    >
      <p className="font-medium">{t("title")}</p>
      <p className="text-sm text-pk-ink-muted">{t("body")}</p>
      <a
        href={href}
        className="inline-flex min-h-11 items-center text-sm font-medium text-pk-accent-text underline underline-offset-4"
      >
        {t("action")}
      </a>
    </div>
  );
}

/** Prompt 67 R.10: the two AI-allowed round modes, linked to the library. */
function RoundCards({ href }: { href: string }) {
  const t = useTranslations("prepkit.rounds.entry");
  return (
    <>
      {(["review", "direct_verify"] as const).map((mode) => (
        <div
          key={mode}
          className="min-w-0 space-y-1 rounded-pk border border-pk-line px-3 py-3"
          data-practice-source={`round-${mode}`}
        >
          <p className="font-medium">{t(`${mode}.title`)}</p>
          <p className="text-sm text-pk-ink-muted">{t(`${mode}.body`)}</p>
          <a
            href={`${href}?mode=${mode}`}
            className="inline-flex min-h-11 items-center text-sm font-medium text-pk-accent-text underline underline-offset-4"
          >
            {t("action")}
          </a>
        </div>
      ))}
    </>
  );
}

const sources: PracticeQuestionSource[] = ["interviewer", "catalog", "landing"];

/**
 * Step 1, Choose question: the mode (all four stay selectable), and where
 * the first question comes from: the interviewer, an approved catalog
 * question, or the landing question whose answer was carried over.
 */
export function SetupQuestionStep({
  mode,
  onMode,
  persona = "neutral",
  onPersona = () => {},
  source,
  onSource,
  question,
  onQuestion,
  landing,
  cleared,
  jobHref = null,
  roundsHref = null,
}: {
  /** Prompt 67: the targeted-prep entry, present only when it is switched on. */
  jobHref?: string | null;
  /** Prompt 67: the AI-allowed round library, when that feature is on. */
  roundsHref?: string | null;
  mode: InterviewSettings["mode"];
  onMode: (mode: InterviewSettings["mode"]) => void;
  persona?: InterviewSettings["persona"];
  onPersona?: (persona: InterviewSettings["persona"]) => void;
  source: PracticeQuestionSource;
  onSource: (source: PracticeQuestionSource) => void;
  question: PracticeQuestion | null;
  onQuestion: (question: PracticeQuestion) => void;
  landing: { mode: InterviewSettings["mode"]; question: string } | null;
  /** Mode of a question removed because it did not match the new mode. */
  cleared: InterviewSettings["mode"] | null;
}) {
  const t = useTranslations("prepkit.practice");
  const i = useTranslations("prepkit.interview");
  const chosen = question && question.mode === mode ? question : null;
  return (
    <div className="min-w-0 space-y-4">
      <ChoiceGroup
        label={t("mode")}
        value={mode}
        onChange={onMode}
        choices={INTERVIEW_MODES.map((value) => ({
          value,
          title: i(`modes.${value}`),
          hint: t(`wizard.modeHints.${value}`),
          icon:
            value === "technical" ? (
              <Code2 />
            ) : value === "behavioral" ? (
              <MessagesSquare />
            ) : value === "system_design" ? (
              <Network />
            ) : (
              <Sparkles />
            ),
        }))}
      />
      <ChoiceGroup
        segmented
        label={t("persona")}
        value={persona}
        onChange={onPersona}
        choices={(["supportive", "neutral", "challenging"] as const).map(
          (value, index) => ({
            value,
            title: i(`personas.${value}`),
            hint: t(`wizard.styleHints.${value}`),
            icon: ["🙂", "😐", "😤"][index],
          }),
        )}
      />
      {/* P1-16: one disclosure (token chevron, no duplicate legend), the
          descriptions inside each option box, and the catalog list with
          Random inside the same bordered box as its option. */}
      <PkDisclosure
        defaultOpen={source !== "interviewer" || undefined}
        summary={t("setupFlow.source.legend")}
        className="min-w-0"
      >
        <fieldset className="min-w-0 space-y-2">
          <legend className="sr-only">{t("setupFlow.source.legend")}</legend>
          {jobHref ? <JobSourceCard href={jobHref} /> : null}
          {roundsHref ? <RoundCards href={roundsHref} /> : null}
          {sources
            .filter((value) => value !== "landing" || landing)
            .map((value) => (
              <div
                key={value}
                className="min-w-0 rounded-pk border border-pk-line px-3 has-[:checked]:border-pk-accent"
                data-practice-source={value}
              >
                <PkRadio
                  name="practice-question-source"
                  value={value}
                  checked={source === value}
                  onChange={() => onSource(value)}
                  label={t(`setupFlow.source.${value}`)}
                  hint={
                    value === "landing" && landing ? (
                      <bdi dir="auto">{landing.question}</bdi>
                    ) : (
                      t(`setupFlow.source.${value}Help`)
                    )
                  }
                />
                {value === "catalog" && source === "catalog" ? (
                  <div className="min-w-0 space-y-3 border-t border-pk-line py-3">
                    <SetupQuestionPicker
                      key={mode}
                      mode={mode}
                      selected={chosen}
                      onPick={onQuestion}
                    />
                  </div>
                ) : null}
              </div>
            ))}
        </fieldset>
      </PkDisclosure>
      {cleared ? (
        <p
          role="status"
          className="rounded-pk border border-pk-warning p-3 text-sm"
          data-practice-question-cleared
        >
          {t("selectedQuestionMismatch", { mode: i(`modes.${cleared}`) })}
        </p>
      ) : null}
    </div>
  );
}
