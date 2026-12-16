"use client";

// Prompt 71 P7.4: the "Guide me" button (ported from Pulsy `components/guide/guide-launcher.tsx`): fixed at the
// inline-end bottom corner above the member tab bar, safe-area aware (`.pk-guide-launcher`). Icon and label from `sm`
// up, icon only below with the name in `aria-label`. 44 × 44 px, `rounded-md`, `shadow-sm`, no motion. CSS hides it
// while a modal window is open.
import { CircleHelp } from "lucide-react";

import { GUIDE_LAUNCHER_ID } from "@/lib/prepkit/guide/entry";

export interface GuideLauncherProps {
  label: string;
  name: string;
  onOpen: () => void;
  /** The pointer came over the button or it took the focus: the picker's words start loading. */
  onWarm?: () => void;
}

export function GuideLauncher({
  label,
  name,
  onOpen,
  onWarm,
}: GuideLauncherProps) {
  return (
    <button
      id={GUIDE_LAUNCHER_ID}
      type="button"
      aria-label={name}
      aria-haspopup="dialog"
      onClick={onOpen}
      onPointerEnter={onWarm}
      onFocus={onWarm}
      data-guide-launcher=""
      className="pk-guide-launcher inline-flex h-11 min-w-11 items-center justify-center gap-2 rounded-md border border-pk-line bg-pk-surface px-3 text-sm font-medium text-pk-ink shadow-pk-sm hover:bg-pk-sunken focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pk-focus"
    >
      <CircleHelp aria-hidden className="size-5" />
      <span aria-hidden className="hidden sm:inline" data-guide-launcher-label>
        {label}
      </span>
    </button>
  );
}
