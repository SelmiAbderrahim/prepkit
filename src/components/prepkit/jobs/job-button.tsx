"use client";

import * as React from "react";

import { PkButton, type PkButtonProps } from "@/components/prepkit/button";
import { useHydrated } from "@/components/prepkit/hydration";

/**
 * A job-page button whose action exists only in JavaScript. Until its tree
 * hydrates it is disabled and busy, so an early click is refused instead of
 * submitting the form natively and reloading the page (which dropped an
 * interview date typed before hydration in WebKit).
 */
export const JobButton = React.forwardRef<HTMLButtonElement, PkButtonProps>(
  ({ disabled, ...props }, ref) => {
    const hydrated = useHydrated();
    return (
      <PkButton
        ref={ref}
        {...props}
        disabled={!hydrated || disabled}
        aria-busy={!hydrated || props["aria-busy"] ? true : undefined}
        data-pk-hydration-gate={hydrated ? "ready" : "pending"}
      />
    );
  },
);
JobButton.displayName = "JobButton";
