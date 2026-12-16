"use client";

import type { Locale } from "@/lib/i18n/config";
import type { InterviewModelOption } from "@/lib/prepkit/interview";
import type { PracticeBlock } from "@/lib/prepkit/practice-setup";
import { useTranslations } from "next-intl";
import { CostEstimate } from "./cost-estimate";
import { SetupActions } from "./practice-setup";

/**
 * Step 3, Connect key (after the key field): the session cost estimate and
 * the single primary "Start practice" action. The key field itself stays
 * mounted by the page between these two parts, so moving back and forward
 * keeps the key in memory instead of asking for it again.
 */
export function SetupConnectFinish({
  model,
  locale,
  onBack,
  onStart,
  block,
}: {
  model: InterviewModelOption | undefined;
  locale: Locale;
  onBack: () => void;
  onStart: () => void;
  block: PracticeBlock | null;
}) {
  const t = useTranslations("prepkit.practice");
  return (
    <div className="min-w-0 space-y-4" data-practice-connect-finish>
      <CostEstimate option={model} locale={locale} />
      <SetupActions
        id="practice-start"
        label={t("start")}
        onPrimary={onStart}
        block={block}
        onBack={onBack}
      />
    </div>
  );
}
