import type * as React from "react";

import { cn } from "@/lib/utils";

/**
 * Shared form-control look: 44px tall, 10px radius, a 3:1 border that turns
 * accent on focus (the shell adds the 2px focus ring), and a danger border
 * when `aria-invalid` is set. 16px text avoids zoom on iOS.
 */
export const pkControlClass =
  "min-h-11 w-full min-w-0 rounded-pk border border-pk-line-strong bg-pk-surface px-3 text-base text-pk-ink placeholder:text-pk-ink-muted transition-colors duration-150 ease-out hover:border-pk-ink-muted focus-visible:border-pk-accent disabled:cursor-not-allowed disabled:bg-pk-sunken disabled:opacity-70 aria-[invalid=true]:border-pk-danger motion-reduce:transition-none";

export const pkTextareaClass = cn(pkControlClass, "min-h-28 py-2.5 leading-6");

/** Label above, control, then help and error text below. */
export function PkField({
  id,
  label,
  hint,
  error,
  className,
  children,
}: {
  /** The control's id; the label, hint, and error refer to it. */
  id: string;
  label: React.ReactNode;
  hint?: React.ReactNode;
  error?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-1.5", className)}>
      <label htmlFor={id} className="text-sm font-medium text-pk-ink">
        {label}
      </label>
      {children}
      {hint ? (
        <p id={`${id}-hint`} className="text-sm text-pk-ink-muted">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={`${id}-error`} className="text-sm font-medium text-pk-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}
