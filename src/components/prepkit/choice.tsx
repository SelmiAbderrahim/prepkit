import { Check } from "lucide-react";
import * as React from "react";

import { cn } from "@/lib/utils";

import { pkControlClass } from "./field";

/**
 * Prompt 62 SF.4: token-styled native choices. The inputs stay native
 * (keyboard, forms and assistive technology unchanged); only their paint
 * changes. Each sits in a 44px label row and works before hydration.
 */
/**
 * Prompt 70 P1-1: the rules are the `.pk-choice*` classes in globals.css;
 * `peer` stays literal so the check mark can follow the input's state.
 */
/** Square box; the check icon is drawn by `PkCheckbox`. */
export const pkCheckboxClass = "peer pk-choice pk-checkbox";

/** Round box; a surface-coloured inset ring leaves an accent dot when checked. */
export const pkRadioClass = "peer pk-choice pk-radio";

/**
 * A select with the shared control look. The chevron comes from the global
 * `.pk-root select` rule (inline end, mirrored in RTL), which also reserves
 * the end padding.
 */
export const pkSelectClass = cn(pkControlClass, "cursor-pointer");

type ChoiceProps = Omit<
  React.InputHTMLAttributes<HTMLInputElement>,
  "type" | "children"
> & {
  label: React.ReactNode;
  /** Secondary line under the label, linked through `aria-describedby`. */
  hint?: React.ReactNode;
  /**
   * Content at the inline end of the row, such as a facet count. It is part
   * of the label, so it belongs in the accessible name.
   */
  trailing?: React.ReactNode;
  /** Classes for the label row. */
  className?: string;
};

function Choice({
  type,
  label,
  hint,
  trailing,
  className,
  id,
  ...input
}: ChoiceProps & { type: "checkbox" | "radio" }) {
  const autoId = React.useId();
  const hintId = hint ? `${id ?? autoId}-hint` : undefined;
  return (
    <label className={cn("pk-choice-row", className)}>
      <span className="mt-0.5 inline-grid shrink-0 place-items-center">
        <input
          {...input}
          id={id}
          type={type}
          aria-describedby={
            [input["aria-describedby"], hintId].filter(Boolean).join(" ") ||
            undefined
          }
          className={type === "checkbox" ? pkCheckboxClass : pkRadioClass}
        />
        {type === "checkbox" ? (
          <Check aria-hidden strokeWidth={3} className="pk-choice-check" />
        ) : null}
      </span>
      <span
        className={cn("flex min-w-0 flex-col gap-0.5", trailing && "flex-1")}
      >
        <span className="font-medium">{label}</span>
        {hint ? (
          // Kept out of the accessible name; it is the description instead.
          <span id={hintId} aria-hidden className="text-pk-ink-muted">
            {hint}
          </span>
        ) : null}
      </span>
      {trailing ? <span className="ms-auto shrink-0">{trailing}</span> : null}
    </label>
  );
}

/** A native checkbox with a token box and check mark. */
export function PkCheckbox(props: ChoiceProps) {
  return <Choice {...props} type="checkbox" />;
}

/** A native radio with a token ring and dot. Group radios by `name`. */
export function PkRadio(props: ChoiceProps) {
  return <Choice {...props} type="radio" />;
}

/** A native select with the shared control look and the token chevron. */
export function PkSelect({
  className,
  ...props
}: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...props} className={cn(pkSelectClass, className)} />;
}

/**
 * Native `<details>` disclosure. The summary has no browser triangle; the
 * global `.pk-root summary` rule draws a token chevron at the inline start
 * that points to the inline end and turns down when open.
 */
export function PkDisclosure({
  summary,
  defaultOpen,
  className,
  summaryClassName,
  children,
}: {
  summary: React.ReactNode;
  defaultOpen?: boolean;
  className?: string;
  summaryClassName?: string;
  children?: React.ReactNode;
}) {
  return (
    <details
      open={defaultOpen}
      className={cn("group rounded-pk border border-pk-line", className)}
    >
      <summary
        className={cn(
          "flex min-h-11 cursor-pointer items-center rounded-pk px-3 text-sm font-medium text-pk-ink hover:bg-pk-sunken",
          summaryClassName,
        )}
      >
        {summary}
      </summary>
      <div className="px-3 pb-3 pt-1 text-sm text-pk-ink-muted">{children}</div>
    </details>
  );
}
