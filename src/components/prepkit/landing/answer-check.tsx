import { Check, CircleDashed, CircleHelp } from "lucide-react";
import type { RefObject } from "react";

import type {
  LandingSignal,
  LandingSignalId,
} from "@/lib/prepkit/landing-check";

import { PkTag } from "../tag";

export type AnswerCheckLabels = {
  title: string;
  tag: string;
  caption: string;
  /** Preformatted on the server, indexed by the found count (0 to 4). */
  summary: string[];
  found: string;
  missing: string;
  notChecked: string;
  /** Only the current mode's signals are sent to the browser. */
  signal: Partial<Record<LandingSignalId, { label: string; tip: string }>>;
};

/**
 * The home page quick check result. Laid out like the sample report so the
 * visitor sees the shape of the real report, but labeled as a quick check:
 * found / not yet / not checked, the visitor's own sentence as the quote,
 * and no score. `dir="auto"` keeps a quote in another script readable in
 * any page direction.
 */
export function AnswerCheck({
  id,
  labels,
  signals,
  headingRef,
  children,
}: {
  id: string;
  labels: AnswerCheckLabels;
  signals: LandingSignal[];
  headingRef?: RefObject<HTMLHeadingElement | null>;
  /** The next step (the full AI feedback action). */
  children?: React.ReactNode;
}) {
  const found = signals.filter((s) => s.status === "found").length;
  return (
    <section
      aria-labelledby={`${id}-title`}
      data-answer-check
      className="rounded-pk-lg border border-pk-line bg-pk-canvas p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-center gap-2">
        <PkTag tone="accent">{labels.tag}</PkTag>
        <h3
          id={`${id}-title`}
          ref={headingRef}
          tabIndex={-1}
          className="text-base font-semibold text-pk-ink outline-none"
        >
          {labels.title}
        </h3>
      </div>
      <p className="mt-2 text-pk-xs text-pk-ink-muted">{labels.caption}</p>
      <p className="mt-3 text-sm font-medium text-pk-ink" aria-live="polite">
        {labels.summary[found]}
      </p>
      <ul className="mt-3 space-y-3">
        {signals.map((signal) => {
          const copy = labels.signal[signal.id];
          if (!copy) return null;
          return (
            <li
              key={signal.id}
              data-signal={signal.id}
              data-status={signal.status}
              className="flex gap-3 border-t border-pk-line pt-3 first:border-t-0 first:pt-0"
            >
              {signal.status === "found" ? (
                <Check
                  aria-hidden
                  className="mt-0.5 size-4 shrink-0 text-pk-accent-text"
                />
              ) : signal.status === "missing" ? (
                <CircleDashed
                  aria-hidden
                  className="mt-0.5 size-4 shrink-0 text-pk-ink-faint"
                />
              ) : (
                <CircleHelp
                  aria-hidden
                  className="mt-0.5 size-4 shrink-0 text-pk-ink-faint"
                />
              )}
              <div className="min-w-0 flex-1 text-sm">
                <p className="font-medium text-pk-ink">
                  {copy.label}
                  <span className="ms-2 text-pk-xs font-normal text-pk-ink-muted">
                    {signal.status === "found"
                      ? labels.found
                      : signal.status === "missing"
                        ? labels.missing
                        : labels.notChecked}
                  </span>
                </p>
                {signal.quote ? (
                  <blockquote
                    dir="auto"
                    className="mt-1.5 line-clamp-3 border-s-2 border-pk-accent ps-3 text-pk-ink [overflow-wrap:anywhere]"
                  >
                    {signal.quote}
                  </blockquote>
                ) : (
                  <p className="mt-1 text-pk-ink-muted">{copy.tip}</p>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {children ? <div className="mt-4">{children}</div> : null}
    </section>
  );
}
