"use client";

import { useTranslations } from "next-intl";
import { useRef } from "react";

import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from "@/components/ui/sheet";

import { StepNav, useStepSheetContext } from "./roadmap-progress";

/**
 * Prompt 66 6.2: the mobile step list as a bottom sheet. Radix Dialog gives
 * the labelled dialog, focus trap, Escape and backdrop close, body scroll
 * lock; focus goes back to the "Steps" button. Choosing a step closes the
 * sheet and opens that step instead of returning focus. Loaded only when a
 * reader first opens it, then kept mounted so the close can hand focus
 * back.
 */
export default function RoadmapStepSheet({
  open,
  onOpenChange,
  returnFocus,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Radix returns focus only to its own trigger; this is ours. */
  returnFocus: () => void;
}) {
  const t = useTranslations("prepkit.detail.timeline");
  const { completed, steps } = useStepSheetContext();
  const chose = useRef(false);
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="bottom"
        closeLabel={t("close")}
        data-step-sheet
        className="max-h-[85dvh] gap-3 rounded-t-pk-xl px-4 pb-6 pt-5"
        onOpenAutoFocus={() => {
          chose.current = false;
        }}
        onCloseAutoFocus={(event) => {
          // The chosen step takes focus; otherwise the "Steps" button does.
          event.preventDefault();
          if (!chose.current) returnFocus();
        }}
      >
        <SheetTitle className="pe-12 text-lg font-semibold text-pk-ink">
          {t("sheetTitle")}
        </SheetTitle>
        <SheetDescription className="text-sm text-pk-ink-muted">
          {t("stepsDone", { done: completed.size, total: steps.length })}
        </SheetDescription>
        <nav aria-label={t("onThisPage")} className="min-h-0 overflow-y-auto">
          <StepNav
            onChoose={() => {
              chose.current = true;
              onOpenChange(false);
            }}
          />
        </nav>
      </SheetContent>
    </Sheet>
  );
}
