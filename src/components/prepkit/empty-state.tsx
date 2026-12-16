import {
  Bookmark,
  ChartNoAxesColumn,
  Inbox,
  ListChecks,
  Map as MapIcon,
  MessagesSquare,
  Search,
  Ticket,
} from "lucide-react";
import type * as React from "react";

import { cn } from "@/lib/utils";

export type EmptyStateIcon =
  | "bookmark"
  | "roadmap"
  | "chat"
  | "ticket"
  | "search"
  | "inbox"
  | "progress"
  | "chart";

const ICONS: Record<EmptyStateIcon, React.ComponentType> = {
  bookmark: Bookmark,
  roadmap: MapIcon,
  chat: MessagesSquare,
  ticket: Ticket,
  search: Search,
  inbox: Inbox,
  progress: ListChecks,
  chart: ChartNoAxesColumn,
};

/**
 * Prompt 62 SF.7: what an empty list shows instead of bare text. A context
 * icon says what would be here, the title says that it is empty, the
 * description says how it fills up, and the optional action is the next
 * step (`secondaryAction` sits beside it). `compact` drops the card frame for use inside a card that already
 * has one (dashboard sections). Hook-free, so client lists can render it
 * too; it never announces itself because it renders with its page.
 */
export function EmptyState({
  icon = "inbox",
  title,
  description,
  action,
  secondaryAction,
  headingLevel = 2,
  compact = false,
  className,
}: {
  icon?: EmptyStateIcon;
  title: React.ReactNode;
  description?: React.ReactNode;
  action?: React.ReactNode;
  secondaryAction?: React.ReactNode;
  headingLevel?: 2 | 3 | 4;
  compact?: boolean;
  className?: string;
}) {
  const Heading = `h${headingLevel}` as "h2" | "h3" | "h4";
  const Icon = ICONS[icon];
  return (
    <div
      data-empty-state={icon}
      className={cn(
        "flex flex-col items-start gap-3",
        compact
          ? "py-1"
          : "rounded-pk-lg border border-dashed border-pk-line-strong bg-pk-surface p-6 sm:p-8",
        className,
      )}
    >
      <span
        aria-hidden
        className={cn(
          "inline-flex shrink-0 items-center justify-center rounded-pk bg-pk-sunken text-pk-ink-muted",
          compact ? "size-9 [&_svg]:size-4" : "size-10 [&_svg]:size-5",
        )}
      >
        <Icon />
      </span>
      <div className="flex max-w-pk-prose flex-col gap-1">
        <Heading
          className={cn(
            "font-semibold text-pk-ink",
            compact ? "text-sm" : "text-base sm:text-lg",
          )}
        >
          {title}
        </Heading>
        {description ? (
          <div className="text-sm text-pk-ink-muted">{description}</div>
        ) : null}
      </div>
      {action || secondaryAction ? (
        <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center">
          {action}
          {secondaryAction}
        </div>
      ) : null}
    </div>
  );
}
