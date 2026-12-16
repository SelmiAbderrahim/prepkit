import { AlertCircle, CheckCircle2, LoaderCircle } from "lucide-react";
import { useTranslations } from "next-intl";
import type * as React from "react";

import { cn } from "@/lib/utils";

export type PkSaveState = "idle" | "saving" | "saved" | "error";

/**
 * Prompt 62 SF.11: the inline save indicator. Every label is laid out in
 * the same grid cell (the unused ones invisible), so the slot is always as
 * wide as its longest state and as tall as one line: text appearing or
 * changing never moves the controls around it. Saving and saved speak
 * through a polite `status`; an error uses `alert`. Both live regions are
 * in the HTML from the first render, so the first change is announced.
 */
export function PkStatusSlot({
  state,
  errorMessage,
  savedMessage,
  wrap = false,
  className,
}: {
  state: PkSaveState;
  /** Replaces "Couldn't save" with a specific reason. */
  errorMessage?: string;
  /** Replaces "Saved", for example with a time. */
  savedMessage?: string;
  /**
   * Lets long messages wrap (prompt 62 P2-6, a full-sentence error on a
   * phone). The slot then reserves the height of its longest label, so it
   * still never moves the controls around it.
   */
  wrap?: boolean;
  className?: string;
}) {
  const t = useTranslations("prepkit.ui.status");
  const labels: Record<Exclude<PkSaveState, "idle">, React.ReactNode> = {
    saving: (
      <>
        <LoaderCircle
          aria-hidden
          className="animate-spin motion-reduce:animate-none"
        />
        {t("saving")}
      </>
    ),
    saved: (
      <>
        <CheckCircle2 aria-hidden className="text-pk-success" />
        {savedMessage ?? t("saved")}
      </>
    ),
    error: (
      <>
        <AlertCircle aria-hidden />
        {errorMessage ?? t("error")}
      </>
    ),
  };
  const cell = cn(
    "inline-flex min-w-0 items-center gap-1.5 [grid-area:1/1] [&_svg]:size-4 [&_svg]:shrink-0",
    wrap ? "self-start whitespace-normal" : "whitespace-nowrap",
  );

  return (
    <span
      data-pk-status-slot
      data-state={state}
      className={cn(
        "inline-grid min-h-6 max-w-full items-center text-start text-sm leading-6",
        className,
      )}
    >
      {(["saving", "saved", "error"] as const).map((key) => (
        <span key={key} aria-hidden className={cn(cell, "invisible")}>
          {labels[key]}
        </span>
      ))}
      <span
        role="status"
        aria-live="polite"
        className={cn(cell, "text-pk-ink-muted")}
      >
        {state === "saving" || state === "saved" ? labels[state] : null}
      </span>
      <span role="alert" className={cn(cell, "font-medium text-pk-danger")}>
        {state === "error" ? labels.error : null}
      </span>
    </span>
  );
}
