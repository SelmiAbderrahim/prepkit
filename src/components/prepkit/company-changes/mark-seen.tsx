"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import { memberApi } from "@/lib/prepkit/member-client";

import { JobButton } from "../jobs/job-button";

/** Clear the in-app change notice (prompt 67 C.7). */
export function MarkChangesSeen() {
  const t = useTranslations("prepkit.companyChanges.notice");
  const [state, setState] = useState<"idle" | "busy" | "error">("idle");
  return (
    <div className="flex flex-wrap items-center gap-3">
      <JobButton
        variant="secondary"
        disabled={state === "busy"}
        aria-busy={state === "busy"}
        onClick={async () => {
          setState("busy");
          try {
            await memberApi().companyChanges.markSeen.mutate();
            window.location.reload();
          } catch {
            setState("error");
          }
        }}
      >
        {t("markSeen")}
      </JobButton>
      <p role="status" className="text-sm">
        {state === "error" ? t("error") : ""}
      </p>
    </div>
  );
}
