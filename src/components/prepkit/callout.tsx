import {
  AlertTriangle,
  CheckCircle2,
  Info,
  Lightbulb,
  XCircle,
} from "lucide-react";
import type * as React from "react";

import { cn } from "@/lib/utils";

export type PkCalloutTone =
  | "neutral"
  | "accent"
  | "info"
  | "success"
  | "warning"
  | "danger";

const TONES: Record<PkCalloutTone, { box: string; icon: string }> = {
  neutral: { box: "border-pk-line bg-pk-sunken", icon: "text-pk-ink-muted" },
  accent: {
    box: "border-pk-accent/30 bg-pk-accent-soft",
    icon: "text-pk-accent-text",
  },
  info: { box: "border-pk-info/30 bg-pk-info-soft", icon: "text-pk-info" },
  success: {
    box: "border-pk-success/30 bg-pk-success-soft",
    icon: "text-pk-success",
  },
  warning: {
    box: "border-pk-warning/30 bg-pk-warning-soft",
    icon: "text-pk-warning",
  },
  danger: {
    box: "border-pk-danger/30 bg-pk-danger-soft",
    icon: "text-pk-danger",
  },
};

const ICONS: Record<PkCalloutTone, React.ReactNode> = {
  neutral: <Info />,
  accent: <Lightbulb />,
  info: <Info />,
  success: <CheckCircle2 />,
  warning: <AlertTriangle />,
  danger: <XCircle />,
};

/**
 * Notice, banner, and action callout. Neutral is the quiet notice (sunken,
 * small muted text); accent is the highlight that carries a question, an
 * optional quote with an accent bar, and actions. Status tones follow the
 * same structure. `dismiss` takes a client button so this stays a server
 * component.
 */
export function PkCallout({
  tone = "neutral",
  title,
  icon,
  quote,
  actions,
  dismiss,
  role,
  className,
  children,
}: {
  tone?: PkCalloutTone;
  title?: React.ReactNode;
  /** Replaces the tone icon; pass `null` for none. */
  icon?: React.ReactNode | null;
  quote?: React.ReactNode;
  actions?: React.ReactNode;
  dismiss?: React.ReactNode;
  role?: "note" | "status" | "alert";
  className?: string;
  children?: React.ReactNode;
}) {
  const shownIcon = icon === undefined ? ICONS[tone] : icon;
  return (
    <aside
      role={role}
      className={cn(
        "flex items-start gap-3 rounded-pk-lg border p-4",
        TONES[tone].box,
        className,
      )}
    >
      {shownIcon ? (
        <span
          aria-hidden
          className={cn("mt-0.5 shrink-0 [&_svg]:size-5", TONES[tone].icon)}
        >
          {shownIcon}
        </span>
      ) : null}
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        {title ? <p className="font-semibold text-pk-ink">{title}</p> : null}
        {children ? (
          <div
            className={cn(
              "text-sm [&_a]:font-medium [&_a]:underline [&_a]:underline-offset-4 hover:[&_a]:no-underline",
              tone === "neutral" ? "text-pk-ink-muted" : "text-pk-ink",
            )}
          >
            {children}
          </div>
        ) : null}
        {quote ? (
          <blockquote className="border-s-[3px] border-pk-accent bg-pk-surface/60 py-2 ps-3 pe-2 text-sm text-pk-ink">
            {quote}
          </blockquote>
        ) : null}
        {actions ? (
          <div className="mt-1 flex flex-col gap-2 sm:flex-row sm:flex-wrap">
            {actions}
          </div>
        ) : null}
      </div>
      {dismiss ? <div className="-me-2 -mt-2 shrink-0">{dismiss}</div> : null}
    </aside>
  );
}
