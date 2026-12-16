import { getTranslations } from "next-intl/server";
import type { CSSProperties, ReactNode } from "react";

import type { Locale } from "@/lib/i18n/config";
import {
  LANDING_HERO_MODE,
  LANDING_SAMPLE_REPORTS,
  RUBRIC_SCORE_MAX,
} from "@/lib/prepkit/landing";
import type { InterviewMode } from "@/lib/prepkit/sign-in-intent";
import { cn } from "@/lib/utils";

import { PkTag } from "../tag";

/** Which highlighted phrase in the answer each assessed row quotes. */
const EVIDENCE: Partial<Record<string, 1 | 2>> = {
  correctness: 2,
  communication: 1,
};

/** Milliseconds into the sequence; see `.pk-play` in globals.css. */
const seq = (ms: number) => ({ "--pk-seq": ms }) as CSSProperties;

/**
 * The hero's sample report. The server renders the finished report, rows,
 * scores and bars included, so first paint is complete in light and dark
 * (P2-11). Under `prefers-reduced-motion: no-preference` only the two
 * evidence phrases are swept in. Evidence chips link to the phrase they
 * quote, and hovering one lights it up (`:has()` in globals.css). Labeled
 * as a sample, never a real score.
 */
export async function SampleReport({
  locale,
  className,
}: {
  locale: Locale;
  className?: string;
}) {
  const t = await getTranslations({ locale, namespace: "prepkit.landing" });
  const i = await getTranslations({ locale, namespace: "prepkit.interview" });
  const number = new Intl.NumberFormat(locale);
  const mark = (id: 1 | 2, ms: number) => (chunks: ReactNode) => (
    <mark id={`pk-ev-${id}`} data-ev={id} className="pk-hl" style={seq(ms)}>
      {chunks}
    </mark>
  );

  return (
    <figure
      aria-labelledby="pk-report-caption"
      className={cn("pk-report pk-play", className)}
    >
      <div className="pk-frame overflow-hidden rounded-pk-xl bg-pk-surface/80 shadow-pk-lg supports-[backdrop-filter]:backdrop-blur-md">
        <div className="flex items-center justify-between gap-3 border-b border-pk-line px-5 py-3.5">
          <p className="flex items-center gap-2 text-sm font-medium text-pk-ink">
            <span
              aria-hidden
              className="size-2 rounded-full bg-pk-accent shadow-[0_0_12px_hsl(var(--pk-accent))]"
            />
            {t("demo.report")}
            <span className="text-pk-ink-faint">·</span>
            <span className="text-pk-ink-muted">
              {i(`modes.${LANDING_HERO_MODE}`)}
            </span>
          </p>
          <PkTag tone="warning">{t("demo.label")}</PkTag>
        </div>

        <div className="px-5 pb-5 pt-4">
          <p className="text-pk-xs font-medium uppercase tracking-wider text-pk-ink-faint">
            {t("demo.answerLabel")}
          </p>
          <blockquote className="mt-2 text-[0.9375rem] leading-relaxed text-pk-ink">
            {t.rich("demo.answer", { ev1: mark(1, 200), ev2: mark(2, 600) })}
          </blockquote>

          <dl className="mt-5 grid gap-px overflow-hidden rounded-pk-lg border border-pk-line bg-pk-line">
            {LANDING_SAMPLE_REPORTS[LANDING_HERO_MODE].map((row) => {
              const ev = EVIDENCE[row.criterion];
              return (
                <div
                  key={row.criterion}
                  className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-2 bg-pk-surface px-4 py-3"
                  data-report-row={row.criterion}
                >
                  <dt className="text-sm font-medium text-pk-ink">
                    {i(`rubric.${row.criterion}`)}
                  </dt>
                  <dd className="text-end">
                    {row.score === null ? (
                      <span className="text-pk-xs text-pk-ink-faint">
                        {i("notAssessed")}
                      </span>
                    ) : (
                      // P2-13: the score is one text node ("3/4"), read the
                      // same way by eyes, screen readers and text extraction.
                      <span className="font-pk-mono text-sm tabular-nums text-pk-accent-text">
                        {t("demo.score", {
                          score: number.format(row.score),
                          max: number.format(RUBRIC_SCORE_MAX),
                        })}
                      </span>
                    )}
                  </dd>
                  {row.score === null ? null : (
                    <dd className="col-span-2 flex flex-wrap items-center gap-3">
                      <span
                        aria-hidden
                        className="h-1 flex-1 overflow-hidden rounded-full bg-pk-line"
                      >
                        <span
                          className="block h-full rounded-full bg-pk-accent"
                          style={{
                            width: `${(row.score / RUBRIC_SCORE_MAX) * 100}%`,
                          }}
                        />
                      </span>
                      {ev ? (
                        <a
                          href={`#pk-ev-${ev}`}
                          data-ev={ev}
                          className="inline-flex min-h-11 max-w-full items-center rounded-full border border-pk-accent/30 bg-pk-accent-soft px-2.5 text-pk-xs text-pk-accent-text transition-colors hover:border-pk-accent"
                        >
                          <span className="sr-only">
                            {t("demo.evidenceChip")}:{" "}
                          </span>
                          <span className="truncate">
                            {t("demo.quoted", { quote: t(`demo.quote${ev}`) })}
                          </span>
                        </a>
                      ) : null}
                    </dd>
                  )}
                </div>
              );
            })}
          </dl>
        </div>
      </div>
      <figcaption
        id="pk-report-caption"
        className="mt-3 text-center text-pk-xs text-pk-ink-faint"
      >
        {t("demo.caption")}
      </figcaption>
    </figure>
  );
}

/**
 * The full sample report for one practice mode, opened from "See a sample
 * report" beside the try-it action (prompt 61). Everything is prewritten
 * catalog copy: the question, a fictional answer, a score or an explicit
 * "not assessed" per criterion, and the note that cites the answer. It is
 * labeled a sample, scores nothing the visitor typed, and needs no account,
 * key or model call. Static markup, so reduced motion changes nothing.
 */
export async function LandingSampleReportBody({
  locale,
  mode,
}: {
  locale: Locale;
  mode: InterviewMode;
}) {
  const t = await getTranslations({ locale, namespace: "prepkit.landing" });
  const i = await getTranslations({ locale, namespace: "prepkit.interview" });
  const number = new Intl.NumberFormat(locale);
  const titleId = `pk-sample-${mode}-title`;

  return (
    <section
      aria-labelledby={titleId}
      data-sample-report={mode}
      className="mt-4 rounded-pk-lg border border-pk-line bg-pk-canvas p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-center gap-2">
        <PkTag tone="warning">{t("demo.label")}</PkTag>
        <h3 id={titleId} className="text-base font-semibold text-pk-ink">
          {t("sampleReport.title", { mode: i(`modes.${mode}`) })}
        </h3>
      </div>
      <p className="mt-2 text-pk-xs text-pk-ink-muted">{t("demo.caption")}</p>

      <dl className="mt-4 space-y-3 text-sm">
        <div>
          <dt className="text-pk-xs font-medium uppercase tracking-wider text-pk-ink-faint">
            {t("practice.interviewer")}
          </dt>
          <dd className="mt-1 text-pk-ink">{t(`samples.${mode}.question`)}</dd>
        </div>
        <div>
          <dt className="text-pk-xs font-medium uppercase tracking-wider text-pk-ink-faint">
            {t("sampleReport.answerLabel")}
          </dt>
          <dd className="mt-1 border-s-2 border-pk-line-strong ps-3 text-pk-ink">
            {t(`samples.${mode}.answer`)}
          </dd>
        </div>
      </dl>

      <table className="mt-4 w-full border-collapse text-start text-sm">
        <caption className="mb-2 text-start font-medium text-pk-ink">
          {t("sampleReport.rubric")}
        </caption>
        <tbody>
          {LANDING_SAMPLE_REPORTS[mode].map((row) => (
            <tr
              key={row.criterion}
              className="border-t border-pk-line align-top"
            >
              <th
                scope="row"
                className="py-2 pe-3 text-start font-medium [overflow-wrap:normal]"
              >
                {i(`rubric.${row.criterion}`)}
              </th>
              <td className="py-2 pe-3 whitespace-nowrap">
                {row.score === null ? (
                  <span className="text-pk-ink-faint">{i("notAssessed")}</span>
                ) : (
                  <span className="font-pk-mono tabular-nums text-pk-accent-text">
                    {t("demo.score", {
                      score: number.format(row.score),
                      max: number.format(RUBRIC_SCORE_MAX),
                    })}
                  </span>
                )}
              </td>
              <td className="py-2 text-pk-ink-muted">
                {t(`samples.${mode}.notes.${row.criterion}`)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-3 text-pk-xs text-pk-ink-muted">
        {t("sampleReport.notYours")}
      </p>
    </section>
  );
}
