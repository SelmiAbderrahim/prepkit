import {
  AlertTriangle,
  Clock,
  Compass,
  Inbox,
  Lock,
  RotateCcw,
  WifiOff,
} from "lucide-react";
import type * as React from "react";

import { cn } from "@/lib/utils";

export type StateKind =
  | "empty"
  | "error"
  | "recovery"
  | "denied"
  | "notFound"
  | "unavailable"
  | "expired"
  | "offline";

const ICONS: Record<StateKind, React.ReactNode> = {
  empty: <Inbox />,
  error: <AlertTriangle />,
  recovery: <RotateCcw />,
  denied: <Lock />,
  notFound: <Compass />,
  unavailable: <Clock />,
  expired: <Clock />,
  offline: <WifiOff />,
};

const TONES: Record<StateKind, string> = {
  empty: "bg-pk-sunken text-pk-ink-muted",
  error: "bg-pk-danger-soft text-pk-danger",
  recovery: "bg-pk-info-soft text-pk-info",
  denied: "bg-pk-warning-soft text-pk-warning",
  notFound: "bg-pk-sunken text-pk-ink-muted",
  unavailable: "bg-pk-sunken text-pk-ink-muted",
  expired: "bg-pk-warning-soft text-pk-warning",
  offline: "bg-pk-warning-soft text-pk-warning",
};

/**
 * One component for every non-success state: what happened, and the
 * safest next action. `headingLevel` keeps the page outline intact (use 1
 * when the state is the whole page). Errors announce themselves with
 * `role="alert"`; other states use a polite `status` only when `live` is
 * set, because a state rendered with the page needs no announcement.
 */
export function StatePanel({
  kind,
  title,
  body,
  headingLevel = 2,
  primaryAction,
  secondaryAction,
  live = false,
  className,
  children,
}: {
  kind: StateKind;
  title: string;
  body?: React.ReactNode;
  headingLevel?: 1 | 2 | 3;
  primaryAction?: React.ReactNode;
  secondaryAction?: React.ReactNode;
  live?: boolean;
  className?: string;
  children?: React.ReactNode;
}) {
  const Heading = `h${headingLevel}` as "h1" | "h2" | "h3";
  const role = kind === "error" && live ? "alert" : live ? "status" : undefined;
  return (
    <section
      role={role}
      className={cn(
        "flex flex-col items-start gap-4 rounded-pk-lg border border-pk-line bg-pk-surface p-6 shadow-pk-sm sm:p-8",
        className,
      )}
    >
      <span
        aria-hidden
        className={cn(
          "inline-flex size-10 items-center justify-center rounded-pk [&_svg]:size-5",
          TONES[kind],
        )}
      >
        {ICONS[kind]}
      </span>
      <div className="flex max-w-pk-prose flex-col gap-2">
        <Heading
          className={cn(
            "font-semibold tracking-tight text-pk-ink",
            headingLevel === 1 ? "text-2xl" : "text-lg",
          )}
        >
          {title}
        </Heading>
        {body ? <div className="text-sm text-pk-ink-muted">{body}</div> : null}
      </div>
      {children}
      {primaryAction || secondaryAction ? (
        <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row sm:flex-wrap">
          {primaryAction}
          {secondaryAction}
        </div>
      ) : null}
    </section>
  );
}
