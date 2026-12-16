import { Slot } from "@radix-ui/react-slot";
import { type VariantProps, cva } from "class-variance-authority";
import { LoaderCircle } from "lucide-react";
import * as React from "react";

import { cn } from "@/lib/utils";

/**
 * Prompt 62 SF.2: the one disabled look for every button. A disabled
 * control that is not busy drops its variant colours for `ink-muted` text
 * on `sunken` with a hairline `line` border and no shadow, at full opacity:
 * 6.87:1 (light) and 9.04:1 (dark), so its label stays readable (WCAG AA).
 * The old `opacity: 0.6` gave a primary label only 2.71:1 in light mode.
 * Busy (`aria-busy`, a spinner or a hydration gate) is in-flight work, not
 * a refusal: it keeps its colours, dims, and shows a progress cursor.
 * Prompt 70 P1-1: the rules are the `.pk-disabled` class in globals.css.
 */
export const pkDisabledClass = "pk-disabled";

/**
 * Wraps a control with its visible "why is this disabled" helper text. The
 * caller links the control to `id` through `aria-describedby`.
 *
 * Callers that accept a reason always render this wrapper and pass
 * `show={false}` while the control is enabled: adding or removing the
 * wrapper would remount the control and drop keyboard focus.
 */
export function PkDisabledReason({
  id,
  reason,
  show = true,
  full = false,
  children,
}: {
  id: string;
  reason: React.ReactNode;
  show?: boolean;
  full?: boolean;
  children: React.ReactNode;
}) {
  return (
    <span
      data-pk-disabled-reason
      className={cn(
        "max-w-full flex-col gap-1.5",
        full ? "flex w-full" : "inline-flex items-start",
      )}
    >
      {children}
      <span id={id} hidden={!show} className="text-sm text-pk-ink-muted">
        {show ? reason : null}
      </span>
    </span>
  );
}

/** Joins `aria-describedby` ids, dropping empty ones. */
export function joinDescribedBy(
  ...ids: Array<string | false | null | undefined>
): string | undefined {
  const joined = ids.filter(Boolean).join(" ");
  return joined || undefined;
}

/**
 * PrepKit action primitive. Every size keeps a 44px minimum touch target.
 * Colors come only from `pk-*` tokens; focus uses the shell focus ring.
 * Hover, active, disabled (`pkDisabledClass`), and busy (`aria-busy`) states
 * are built in.
 */
export const pkButtonVariants = cva("pk-btn pk-disabled", {
  // Prompt 70 P1-1/P1-2: the rules live in `src/styles/globals.css`
  // (`.pk-btn*`, components layer), so a button costs a few class names
  // in the HTML and the RSC payload instead of a long utility string.
  variants: {
    variant: {
      primary: "pk-btn-primary",
      secondary: "pk-btn-secondary",
      /** Ghost with a hairline border: the landing's secondary action. */
      outline: "pk-btn-outline",
      ghost: "pk-btn-ghost",
      danger: "pk-btn-danger",
      link: "pk-btn-link",
    },
    size: {
      md: "pk-btn-md",
      lg: "pk-btn-lg",
      xl: "pk-btn-xl",
      icon: "pk-btn-icon",
    },
    width: { auto: "", full: "w-full" },
  },
  defaultVariants: { variant: "primary", size: "md", width: "auto" },
});

export interface PkButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof pkButtonVariants> {
  asChild?: boolean;
  /** In-flight state: disables the button and shows a spinner. */
  loading?: boolean;
  /**
   * Why the control is disabled. Shown as visible helper text below the
   * button and linked through `aria-describedby`, only while `disabled` or
   * `aria-disabled` is set.
   */
  disabledReason?: React.ReactNode;
}

export const PkButton = React.forwardRef<HTMLButtonElement, PkButtonProps>(
  (
    {
      className,
      variant,
      size,
      width,
      asChild = false,
      loading = false,
      disabledReason,
      children,
      ...props
    },
    ref,
  ) => {
    const Comp = asChild ? Slot : "button";
    const reasonId = React.useId();
    const off =
      Boolean(props.disabled) || String(props["aria-disabled"]) === "true";
    const showReason =
      off && !loading && disabledReason != null && disabledReason !== false;
    const button = (
      <Comp
        ref={ref}
        className={cn(pkButtonVariants({ variant, size, width }), className)}
        {...props}
        aria-describedby={joinDescribedBy(
          props["aria-describedby"],
          showReason && reasonId,
        )}
        {...(loading ? { disabled: true, "aria-busy": true } : {})}
      >
        {loading && !asChild ? (
          <>
            <LoaderCircle
              aria-hidden
              className="animate-spin motion-reduce:animate-none"
            />
            {children}
          </>
        ) : (
          children
        )}
      </Comp>
    );
    // Stable structure: whenever a reason can exist, the wrapper stays.
    if (disabledReason === undefined) return button;
    return (
      <PkDisabledReason
        id={reasonId}
        reason={disabledReason}
        show={showReason}
        full={width === "full"}
      >
        {button}
      </PkDisabledReason>
    );
  },
);
PkButton.displayName = "PkButton";
