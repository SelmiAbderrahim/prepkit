"use client";

import { Shuffle } from "lucide-react";
import Link from "next/link";
import { useRef, useState } from "react";

import { PkButton, pkButtonVariants } from "@/components/prepkit/button";
import { type Locale, prefixLocale } from "@/lib/i18n/config";
import {
  type CatalogQuestion,
  type QuestionIndexFilters,
  questionPracticePath,
} from "@/lib/prepkit/question-modes";
import { trpc } from "@/lib/trpc/client";

type Labels = {
  action: string;
  pending: string;
  resultHeading: string;
  open: string;
  practice: string;
  exhaustedTitle: string;
  exhaustedBody: string;
  empty: string;
  failed: string;
  memberNote: string;
};

type State =
  | { kind: "idle" }
  | { kind: "pending" }
  | {
      kind: "question";
      question: Pick<CatalogQuestion, "slug" | "title" | "mode">;
    }
  | { kind: "exhausted" }
  | { kind: "empty" }
  | { kind: "failed" };

/**
 * Random question for the current filters (prompt 61 P2.3). The server
 * applies the filters again and, for a signed-in member, skips the catalog
 * questions of their last 40 sessions. When all matches were practiced
 * recently it says so rather than repeating one.
 */
export function RandomQuestion({
  locale,
  filters,
  labels,
}: {
  locale: Locale;
  filters: QuestionIndexFilters;
  labels: Labels;
}) {
  const utils = trpc.useUtils();
  const [state, setState] = useState<State>({ kind: "idle" });
  const busy = useRef(false);

  async function pick() {
    if (busy.current) return;
    busy.current = true;
    setState({ kind: "pending" });
    try {
      const result =
        await utils.client.companyQuestions.randomQuestion.query(filters);
      setState(
        result.kind === "question"
          ? {
              kind: "question",
              question: {
                slug: result.question.slug,
                title: result.question.title,
                mode: result.question.mode,
              },
            }
          : { kind: result.kind },
      );
    } catch {
      setState({ kind: "failed" });
    } finally {
      busy.current = false;
    }
  }

  return (
    <section
      aria-labelledby="pk-random-question"
      className="flex flex-col gap-3 rounded-pk-lg border border-dashed border-pk-line-strong p-4"
    >
      <div className="flex flex-wrap items-center gap-3">
        <PkButton
          type="button"
          variant="secondary"
          onClick={() => void pick()}
          aria-busy={state.kind === "pending"}
          disabled={state.kind === "pending"}
          aria-describedby="pk-random-question-note"
        >
          <Shuffle aria-hidden className="size-4" />
          <span id="pk-random-question">
            {state.kind === "pending" ? labels.pending : labels.action}
          </span>
        </PkButton>
        <p id="pk-random-question-note" className="text-xs text-pk-ink-muted">
          {labels.memberNote}
        </p>
      </div>
      <div aria-live="polite" className="min-w-0">
        {state.kind === "question" ? (
          <div className="flex flex-col gap-2">
            <p className="text-sm text-pk-ink-muted">{labels.resultHeading}</p>
            <p
              className="break-words text-base font-semibold text-pk-ink"
              lang="en"
              dir="auto"
            >
              {state.question.title}
            </p>
            <div className="flex flex-wrap gap-3">
              <Link
                prefetch={false}
                href={prefixLocale(
                  questionPracticePath(
                    state.question.slug,
                    state.question.mode,
                  ),
                  locale,
                )}
                className={pkButtonVariants()}
              >
                {labels.practice}
              </Link>
              <Link
                prefetch={false}
                href={prefixLocale(
                  `/questions/${encodeURIComponent(state.question.slug)}`,
                  locale,
                )}
                className={pkButtonVariants({ variant: "secondary" })}
              >
                {labels.open}
              </Link>
            </div>
          </div>
        ) : state.kind === "exhausted" ? (
          <div className="flex flex-col gap-1">
            <p className="text-sm font-semibold text-pk-ink">
              {labels.exhaustedTitle}
            </p>
            <p className="text-sm text-pk-ink-muted">{labels.exhaustedBody}</p>
          </div>
        ) : state.kind === "empty" ? (
          <p className="text-sm text-pk-ink-muted">{labels.empty}</p>
        ) : state.kind === "failed" ? (
          <p role="alert" className="text-sm font-medium text-pk-danger">
            {labels.failed}
          </p>
        ) : null}
      </div>
    </section>
  );
}
