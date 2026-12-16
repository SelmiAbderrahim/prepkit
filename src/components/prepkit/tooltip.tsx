"use client";

import { Slot } from "@radix-ui/react-slot";
import { X } from "lucide-react";
import { useTranslations } from "next-intl";
import * as React from "react";
import { createPortal } from "react-dom";

import { cn } from "@/lib/utils";

import { joinDescribedBy } from "./button";

/**
 * Prompt 62 SF.3: tooltip and popover. Radix Tooltip closes on click and
 * never opens on touch, so this is a small custom leaf instead. Both are
 * positioned with CSS logical sides against an inline wrapper, so `start`
 * and `end` follow the reading direction and nothing measures the page.
 */
export type PkOverlaySide = "top" | "bottom" | "start" | "end";

const SIDE: Record<PkOverlaySide, string> = {
  // Centred over the trigger; the translate flips with the direction.
  top: "bottom-full mb-2 start-1/2 -translate-x-1/2 rtl:translate-x-1/2",
  bottom: "top-full mt-2 start-1/2 -translate-x-1/2 rtl:translate-x-1/2",
  start: "end-full me-2 top-1/2 -translate-y-1/2",
  end: "start-full ms-2 top-1/2 -translate-y-1/2",
};

/** Closes on Escape or a pointer press outside `ref` while `open`. */
function useDismiss(
  open: boolean,
  ref: React.RefObject<HTMLElement | null>,
  close: (reason: "escape" | "outside") => void,
) {
  React.useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close("escape");
    };
    const onPointer = (event: Event) => {
      if (!ref.current?.contains(event.target as Node)) close("outside");
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
    };
  }, [open, ref, close]);
}

/** Gap between a portalled tip and its trigger, in px (matches `ms-2`). */
const PORTAL_GAP = 8;

/**
 * Fixed coordinates for a portalled tip, from the trigger's box. The side
 * is logical: `end` is to the right in LTR and to the left in RTL.
 */
export function portalPosition(
  rect: Pick<DOMRect, "top" | "bottom" | "left" | "right" | "width" | "height">,
  side: PkOverlaySide,
  rtl: boolean,
  viewport: { width: number; height: number },
  gap: number = PORTAL_GAP,
): React.CSSProperties {
  const middleY = rect.top + rect.height / 2;
  const middleX = rect.left + rect.width / 2;
  const towardsRight = (side === "end") !== rtl;
  switch (side) {
    case "start":
    case "end":
      return towardsRight
        ? {
            top: middleY,
            left: rect.right + gap,
            transform: "translateY(-50%)",
          }
        : {
            top: middleY,
            right: viewport.width - rect.left + gap,
            transform: "translateY(-50%)",
          };
    case "top":
      return {
        bottom: viewport.height - rect.top + gap,
        left: middleX,
        transform: "translateX(-50%)",
      };
    default:
      return {
        top: rect.bottom + gap,
        left: middleX,
        transform: "translateX(-50%)",
      };
  }
}

/**
 * A short, non-interactive description for one control. Opens on mouse
 * hover, keyboard focus and a tap (touch toggles it); closes on mouse
 * leave, blur, Escape and a press elsewhere, so it never sticks. The text
 * is always in the DOM (hidden while closed) and is the trigger's
 * `aria-describedby`, so it reads the same with or without a pointer.
 * `children` must be one focusable element that accepts a ref.
 *
 * Prompt 62 P2-10 options: `portal` renders the tip fixed in
 * `document.body`, beside the trigger, so a scrolling or clipped container
 * (the collapsed sidebar rail) cannot cut it off or stack it under the
 * header; `label` makes the tip the visible form of the trigger's own
 * name (an icon-only link with `aria-label`), so it is not announced a
 * second time as a description; `disabled` turns it off without changing
 * the tree, so toggling it never remounts the focused control.
 */
export function PkTooltip({
  content,
  side = "top",
  portal = false,
  offset = PORTAL_GAP,
  label = false,
  disabled = false,
  className,
  wrapperClassName,
  children,
}: {
  content: React.ReactNode;
  side?: PkOverlaySide;
  portal?: boolean;
  /** Portal only: distance from the trigger in px (default 8). */
  offset?: number;
  label?: boolean;
  disabled?: boolean;
  className?: string;
  /** Classes for the wrapper; defaults to an inline box. */
  wrapperClassName?: string;
  children: React.ReactElement;
}) {
  const id = React.useId();
  const [openState, setOpen] = React.useState(false);
  const open = openState && !disabled;
  const wrapper = React.useRef<HTMLSpanElement>(null);
  const pointer = React.useRef<string | null>(null);
  const [mounted, setMounted] = React.useState(false);
  const [position, setPosition] = React.useState<React.CSSProperties | null>(
    null,
  );
  const close = React.useCallback(() => setOpen(false), []);
  useDismiss(open, wrapper, close);
  const childProps = children.props as { "aria-describedby"?: string };

  React.useEffect(() => setMounted(true), []);
  React.useLayoutEffect(() => {
    if (!portal || !open) return;
    const place = () => {
      const trigger = wrapper.current;
      if (!trigger) return;
      setPosition(
        portalPosition(
          trigger.getBoundingClientRect(),
          side,
          getComputedStyle(trigger).direction === "rtl",
          {
            width: document.documentElement.clientWidth,
            height: document.documentElement.clientHeight,
          },
          offset,
        ),
      );
    };
    place();
    window.addEventListener("resize", place);
    // The trigger moved under it (the rail or the page scrolled): close
    // rather than float detached.
    window.addEventListener("scroll", close, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", close, true);
    };
  }, [portal, open, side, close, offset]);

  const tip = (
    <span
      id={id}
      role={label ? undefined : "tooltip"}
      aria-hidden={label ? true : undefined}
      hidden={!open}
      data-side={side}
      data-pk-portal={portal ? "" : undefined}
      style={
        portal && position ? { position: "fixed", ...position } : undefined
      }
      className={cn(
        "pk-root pointer-events-none z-50 w-max max-w-64 rounded-pk-sm bg-pk-ink px-2.5 py-1.5 text-start text-xs font-medium leading-snug text-pk-surface shadow-pk-md",
        portal ? "fixed" : cn("absolute", SIDE[side]),
        className,
      )}
    >
      {content}
    </span>
  );

  return (
    <span ref={wrapper} className={wrapperClassName ?? "relative inline-flex"}>
      <Slot
        aria-describedby={
          label
            ? childProps["aria-describedby"]
            : joinDescribedBy(childProps["aria-describedby"], id)
        }
        onPointerDown={(event: React.PointerEvent) => {
          pointer.current = event.pointerType || "mouse";
        }}
        onPointerEnter={(event: React.PointerEvent) => {
          if (event.pointerType === "mouse") setOpen(true);
        }}
        onPointerLeave={(event: React.PointerEvent) => {
          if (event.pointerType === "mouse") setOpen(false);
        }}
        onFocus={() => {
          // A tap focuses first; let its click decide instead.
          if (pointer.current && pointer.current !== "mouse") return;
          setOpen(true);
        }}
        onBlur={() => {
          pointer.current = null;
          setOpen(false);
        }}
        onClick={() => {
          const kind = pointer.current;
          pointer.current = null;
          if (kind && kind !== "mouse") setOpen((value) => !value);
          else if (kind === "mouse") setOpen(true);
        }}
      >
        {children}
      </Slot>
      {portal
        ? mounted && (!label || open)
          ? createPortal(tip, document.body)
          : null
        : tip}
    </span>
  );
}

/**
 * A click-to-open panel for richer, interactive help. The trigger is a
 * button with `aria-expanded` and `aria-controls`; the panel is a
 * non-modal `dialog` named by `title`, with a close button. Escape and the
 * close button return focus to the trigger; a press outside or focus
 * leaving the trigger and panel closes it. It does not open on hover,
 * because a panel with controls must not vanish under a moving pointer.
 */
export function PkPopover({
  trigger,
  triggerLabel,
  title,
  side = "bottom",
  triggerClassName,
  triggerAttributes,
  className,
  children,
}: {
  /** Visible trigger content (text, or an icon with `triggerLabel`). */
  trigger: React.ReactNode;
  /** `data-*` hooks for the trigger button (tests, analytics-free). */
  triggerAttributes?: Record<`data-${string}`, string | boolean>;
  /** Accessible name when `trigger` is an icon. */
  triggerLabel?: string;
  title: React.ReactNode;
  side?: PkOverlaySide;
  triggerClassName?: string;
  className?: string;
  children: React.ReactNode;
}) {
  const t = useTranslations("prepkit.ui.popover");
  const id = React.useId();
  const [open, setOpen] = React.useState(false);
  const wrapper = React.useRef<HTMLSpanElement>(null);
  const button = React.useRef<HTMLButtonElement>(null);
  const close = React.useCallback((reason: "escape" | "outside") => {
    setOpen(false);
    if (reason === "escape") button.current?.focus();
  }, []);
  useDismiss(open, wrapper, close);

  return (
    <span
      ref={wrapper}
      className="relative inline-flex"
      onBlur={(event) => {
        const next = event.relatedTarget as Node | null;
        if (next && !wrapper.current?.contains(next)) setOpen(false);
      }}
    >
      <button
        {...triggerAttributes}
        ref={button}
        type="button"
        aria-expanded={open}
        aria-controls={`${id}-panel`}
        aria-label={triggerLabel}
        onClick={() => setOpen((value) => !value)}
        className={cn(
          "inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-pk text-sm font-medium text-pk-accent-text hover:bg-pk-sunken",
          triggerClassName,
        )}
      >
        {trigger}
      </button>
      <div
        id={`${id}-panel`}
        role="dialog"
        aria-labelledby={`${id}-title`}
        hidden={!open}
        data-side={side}
        className={cn(
          "pk-root absolute z-50 w-72 max-w-[calc(100vw-2rem)] rounded-pk-lg border border-pk-line-strong bg-pk-raised p-4 text-start text-sm text-pk-ink shadow-pk-md",
          SIDE[side],
          className,
        )}
      >
        <div className="flex items-start gap-2">
          <p id={`${id}-title`} className="min-w-0 flex-1 pt-2.5 font-semibold">
            {title}
          </p>
          <button
            type="button"
            aria-label={t("close")}
            onClick={() => close("escape")}
            className="-me-2 -mt-1 inline-flex size-11 shrink-0 items-center justify-center rounded-pk text-pk-ink-muted hover:bg-pk-sunken hover:text-pk-ink"
          >
            <X aria-hidden className="size-4" />
          </button>
        </div>
        <div className="mt-1 text-pk-ink-muted">{children}</div>
      </div>
    </span>
  );
}
