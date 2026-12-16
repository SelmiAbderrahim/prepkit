"use client";

// Prompt 71 P7.4 (ported from Pulsy `components/guide-launcher-preference.tsx`): the settings switch that shows or
// hides the "Guide me" button. Saved on the account (`guide.setLauncher`) and copied to this device so the button
// follows at once; the guides stay reachable from the palette and the help pages either way.
import { useState } from "react";

import { PkCheckbox } from "@/components/prepkit/choice";
import { announceGuideLauncher } from "@/lib/prepkit/guide/launcher-storage";
import { memberApi } from "@/lib/prepkit/member-client";

export function GuideLauncherPreference({
  userId,
  initial,
  labels,
}: {
  userId: string;
  initial: boolean;
  labels: { label: string; hint: string; saving: string; failed: string };
}) {
  const [on, setOn] = useState(initial);
  const [state, setState] = useState<"idle" | "saving" | "failed">("idle");

  const change = async (next: boolean) => {
    if (state === "saving") return;
    const before = on;
    setOn(next);
    setState("saving");
    try {
      const saved = await memberApi().guide.setLauncher.mutate({
        enabled: next,
      });
      setOn(saved.guideLauncher);
      announceGuideLauncher(userId, saved.guideLauncher);
      setState("idle");
    } catch {
      setOn(before);
      setState("failed");
    }
  };

  return (
    <div className="flex flex-col gap-1">
      <PkCheckbox
        label={labels.label}
        hint={labels.hint}
        checked={on}
        onChange={(event) => void change(event.currentTarget.checked)}
        aria-busy={state === "saving" || undefined}
        data-guide-launcher-preference
      />
      <p
        role={state === "failed" ? "alert" : "status"}
        className={
          state === "failed"
            ? "text-sm font-medium text-pk-danger"
            : "text-sm text-pk-ink-muted"
        }
      >
        {state === "failed"
          ? labels.failed
          : state === "saving"
            ? labels.saving
            : ""}
      </p>
    </div>
  );
}
