import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";

import type { Locale } from "@/lib/i18n/config";
import {
  LANDING_SAMPLE_REPORTS,
  RUBRIC_SCORE_MAX,
} from "@/lib/prepkit/landing";

import { PkTag } from "../tag";
import { LANDING_CONTAINER } from "./section";
import { StepObserver } from "./step-observer";

const STEPS = ["pick", "answer", "report"] as const;
const MODE = "behavioral" as const;

/** Margin note order: which highlighted phrase each rubric row quotes. */
const NOTES = [
  { criterion: "tradeoffs", mark: 1 },
  { criterion: "communication", mark: 2 },
  { criterion: "correctness", mark: null },
] as const;

/**
 * How it works, told by the product. Three short steps scroll past a
 * sticky practice sheet: the question appears, then the answer, then the
 * interviewer underlines phrases, writes margin notes that quote them and
 * scores each criterion. `StepObserver` stages it from the scroll position;
 * the server markup is the finished sheet, which is also what phones,
 * reduced motion and no-JS readers see (CSS in globals.css, `.pk-how`).
 */
export async function HowItWorks({ locale }: { locale: Locale }) {
  const t = await getTranslations({ locale, namespace: "prepkit.landing" });
  const i = await getTranslations({ locale, namespace: "prepkit.interview" });
  const number = new Intl.NumberFormat(locale);
  const rows = LANDING_SAMPLE_REPORTS[MODE];
  const mark = (id: 1 | 2) => (chunks: ReactNode) => (
    <mark className="pk-ann" data-ann={id}>
      {chunks}
      <sup aria-hidden className="pk-ann-ref" data-from="3">
        {number.format(id)}
      </sup>
    </mark>
  );

  return (
    <section
      id="pk-landing-how"
      aria-labelledby="pk-landing-how-heading"
      className="pk-section"
    >
      <div className={LANDING_CONTAINER}>
        <StepObserver
          steps={STEPS.length}
          className="pk-how grid gap-12 lg:grid-cols-12 lg:gap-10"
        >
          <div className="lg:col-span-5">
            <h2
              id="pk-landing-how-heading"
              className="pk-display max-w-md text-pk-h2-sm text-pk-ink lg:text-pk-h2"
            >
              {t("how.title")}
            </h2>
            <ol className="mt-10 lg:mt-0">
              {STEPS.map((step, index) => (
                <li
                  key={step}
                  data-how-step={index + 1}
                  className="pk-how-step flex gap-5 py-4 lg:min-h-[30vh] lg:items-center lg:py-0"
                >
                  <span
                    aria-hidden
                    className="pk-how-num flex size-10 shrink-0 items-center justify-center rounded-full border border-pk-line-strong font-pk-mono text-sm text-pk-ink-muted"
                  >
                    {number.format(index + 1)}
                  </span>
                  <div>
                    <h3 className="text-pk-h3 font-semibold tracking-tight text-pk-ink">
                      {t(`how.steps.${step}.title`)}
                    </h3>
                    <p className="mt-2 max-w-sm text-pk-ink-muted">
                      {t(`how.steps.${step}.body`)}
                    </p>
                  </div>
                </li>
              ))}
            </ol>
          </div>

          <div className="lg:col-span-7">
            <figure
              aria-label={t("how.sheetLabel")}
              className="pk-frame rounded-pk-xl bg-pk-surface p-5 shadow-pk-lg sm:p-7 lg:sticky lg:top-[calc(50vh-15rem)]"
            >
              <div className="flex items-center justify-between gap-3">
                <p className="text-sm text-pk-ink-muted">
                  {i(`modes.${MODE}`)}
                </p>
                <PkTag tone="warning">{t("demo.label")}</PkTag>
              </div>

              <p className="mt-4 rounded-pk-lg bg-pk-sunken p-4 text-[0.9375rem] leading-relaxed text-pk-ink">
                <span className="mb-1 block text-pk-xs font-medium uppercase tracking-wider text-pk-ink-faint">
                  {t("practice.interviewer")}
                </span>
                {t(`samples.${MODE}.question`)}
              </p>

              <div className="mt-4 grid gap-5 sm:grid-cols-[1fr_13rem]">
                <div className="relative" data-from="2">
                  <span className="mb-1 block text-pk-xs font-medium uppercase tracking-wider text-pk-accent-text">
                    {t("practice.you")}
                  </span>
                  <p className="text-[0.9375rem] leading-[1.85] text-pk-ink">
                    {t.rich("how.answer", { a1: mark(1), a2: mark(2) })}
                    <span aria-hidden className="pk-caret" />
                  </p>
                </div>
                <ul className="flex flex-col gap-3 sm:border-s sm:border-pk-line sm:ps-4">
                  {NOTES.map((note, index) => {
                    const row = rows.find(
                      (entry) => entry.criterion === note.criterion,
                    );
                    return (
                      <li
                        key={note.criterion}
                        data-from="3"
                        className="pk-how-note text-pk-xs leading-snug"
                        style={{ transitionDelay: `${index * 120}ms` }}
                      >
                        <span className="flex items-center justify-between gap-2">
                          <span className="font-medium text-pk-ink">
                            {note.mark ? (
                              <span
                                aria-hidden
                                className="me-1 font-pk-mono text-pk-accent-text"
                              >
                                {number.format(note.mark)}
                              </span>
                            ) : null}
                            {i(`rubric.${note.criterion}`)}
                          </span>
                          {row?.score ? (
                            <span className="font-pk-mono tabular-nums text-pk-accent-text">
                              {t("demo.score", {
                                score: number.format(row.score),
                                max: number.format(RUBRIC_SCORE_MAX),
                              })}
                            </span>
                          ) : (
                            <span className="text-pk-ink-faint">
                              {i("notAssessed")}
                            </span>
                          )}
                        </span>
                        <span className="mt-1 block text-pk-ink-muted">
                          {t(`how.notes.${note.criterion}`)}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            </figure>
          </div>
        </StepObserver>
      </div>
    </section>
  );
}
