"use client";

import * as React from "react";

import { cn } from "@/lib/utils";

import { PkDisabledReason, joinDescribedBy, pkDisabledClass } from "./button";

const subscribe = () => () => {};

/**
 * False on the server and during hydration, true once this client tree has
 * hydrated. Uses the server snapshot while hydrating, so the first client
 * render always matches the HTML and the flip is a normal re-render.
 */
export function useHydrated(): boolean {
  return React.useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
}

/**
 * Disabled and busy styling for a JS-only control, shared with the PrepKit
 * button (`pkDisabledClass` in `button.tsx`, prompt 62 SF.2): a control that
 * has not hydrated yet is busy (dimmed, progress cursor); one disabled on
 * purpose gets the AA muted disabled look.
 */
export const pkHydrationGateClass = pkDisabledClass;

export type ClientButtonProps =
  React.ButtonHTMLAttributes<HTMLButtonElement> & {
    /** In-flight work after hydration; also sets `aria-busy`. */
    busy?: boolean;
    /**
     * Why the button is disabled: visible helper text linked through
     * `aria-describedby`, shown only while `disabled` is set.
     */
    disabledReason?: React.ReactNode;
  };

/**
 * A button whose action only exists in JavaScript (theme switch, sidebar
 * collapse, a dialog trigger, a client-validated submit). Until its tree
 * hydrates it renders disabled with `aria-busy="true"`, so an early click
 * is visibly refused instead of silently lost; after hydration it behaves
 * like a plain button. Works as a Radix `asChild` target (refs and props
 * pass through).
 */
export const ClientButton = React.forwardRef<
  HTMLButtonElement,
  ClientButtonProps
>(
  (
    { className, disabled, busy, disabledReason, type = "button", ...props },
    ref,
  ) => {
    const hydrated = useHydrated();
    const waiting = !hydrated || Boolean(busy);
    const reasonId = React.useId();
    const showReason =
      Boolean(disabled) && disabledReason != null && disabledReason !== false;
    const button = (
      <button
        ref={ref}
        type={type}
        {...props}
        disabled={!hydrated || disabled || busy}
        aria-busy={
          waiting || String(props["aria-busy"]) === "true" ? true : undefined
        }
        aria-describedby={joinDescribedBy(
          props["aria-describedby"],
          showReason && reasonId,
        )}
        data-pk-hydration-gate={hydrated ? "ready" : "pending"}
        className={cn(pkHydrationGateClass, className)}
      />
    );
    // Stable structure: whenever a reason can exist, the wrapper stays, so
    // the button never remounts (and never loses focus) when it changes.
    if (disabledReason === undefined) return button;
    return (
      <PkDisabledReason id={reasonId} reason={disabledReason} show={showReason}>
        {button}
      </PkDisabledReason>
    );
  },
);
ClientButton.displayName = "ClientButton";
