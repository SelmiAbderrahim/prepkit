"use client";

import { useTranslations } from "next-intl";
import {
  type MouseEvent,
  type Ref,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";

import {
  type CounterStage,
  type FieldErrors,
  counterStage,
  firstInvalidField,
} from "@/lib/prepkit/form-validation";
import { cn } from "@/lib/utils";

/**
 * Prompt 62 SF.5: per-field errors for a client form. `report` stores the
 * errors found on submit and, once they render, moves focus to the first
 * invalid control in `order` so its `aria-invalid` state and error text are
 * read together. Returns true when the form is invalid.
 */
export function useFieldErrors<F extends string>(
  order: readonly F[],
  controlId: (name: F) => string,
) {
  const [errors, setErrors] = useState<FieldErrors<F>>({});
  const focusNext = useRef<F | undefined>(undefined);

  useEffect(() => {
    const target = focusNext.current;
    if (!target || !errors[target]) return;
    focusNext.current = undefined;
    document.getElementById(controlId(target))?.focus();
  }, [errors, controlId]);

  const clear = useCallback((name: F) => {
    setErrors((current) =>
      current[name] ? { ...current, [name]: undefined } : current,
    );
  }, []);

  const report = useCallback(
    (found: FieldErrors<F>) => {
      focusNext.current = firstInvalidField(order, found);
      setErrors(found);
      return focusNext.current !== undefined;
    },
    [order],
  );

  /**
   * Prompt 70 P3-8: on blur, a filled field shows its format error (a URL,
   * an email, a length) or loses a fixed one. An empty field is left alone:
   * "required" waits for submit. The error line is not a live region, so the
   * message is read once, with the field it describes.
   */
  const checkFormat = useCallback(
    (
      name: F,
      value: string,
      problem: (value: string) => string | undefined,
    ) => {
      if (!value.trim()) return;
      const message = problem(value);
      setErrors((current) =>
        current[name] === message ? current : { ...current, [name]: message },
      );
    },
    [],
  );

  return { errors, setErrors, clear, report, checkFormat };
}

/**
 * The error line under a control. It always renders, so the 20px line is
 * reserved and an error never pushes the controls below it. Point
 * `aria-describedby` at `id` only while `message` is set.
 */
export function FieldError({
  id,
  message,
  className,
}: {
  id: string;
  message?: string | null;
  className?: string;
}) {
  return (
    <p
      id={id}
      className={cn("min-h-5 text-sm font-medium text-pk-danger", className)}
    >
      {message ?? ""}
    </p>
  );
}

export type ErrorSummaryItem = { id: string; label: string };

/**
 * The form-level message: a validation summary with links that move focus
 * to each invalid field, or a send failure (offline, rate limited). It is
 * an `alert` only while it has a message; otherwise it stays in the
 * document as an empty, visually hidden placeholder so the form does not
 * jump when it appears above the fields.
 */
export function ErrorSummary({
  message,
  items = [],
  summaryRef,
  className,
}: {
  message: string | null;
  items?: ErrorSummaryItem[];
  summaryRef?: Ref<HTMLDivElement>;
  className?: string;
}) {
  const jump = (event: MouseEvent<HTMLAnchorElement>, id: string) => {
    const target = document.getElementById(id);
    if (!target) return;
    event.preventDefault();
    target.focus();
  };
  return (
    <div
      ref={summaryRef}
      tabIndex={-1}
      role={message ? "alert" : undefined}
      className={
        message
          ? cn(
              "space-y-2 rounded-pk border border-pk-danger bg-pk-danger-soft p-4 text-sm font-medium text-pk-danger outline-none",
              className,
            )
          : "sr-only"
      }
    >
      {message ? <p>{message}</p> : null}
      {message && items.length > 0 ? (
        <ul className="flex flex-col">
          {items.map((item) => (
            <li key={item.id}>
              <a
                href={`#${item.id}`}
                onClick={(event) => jump(event, item.id)}
                className="inline-flex min-h-11 items-center underline underline-offset-4"
              >
                {item.label}
              </a>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

const ANNOUNCED: ReadonlySet<CounterStage> = new Set(["short", "near", "over"]);

/**
 * A live character counter. The visible count updates on every keystroke
 * but is hidden from assistive technology; a polite live region speaks
 * only when the count crosses a threshold (below the minimum, close to or
 * over the maximum, minimum reached), never on every character.
 */
export function CharacterCounter({
  id,
  length,
  min,
  max,
  className,
}: {
  id: string;
  length: number;
  min?: number;
  max?: number;
  className?: string;
}) {
  const t = useTranslations("prepkit.ui.form");
  const stage = counterStage(length, { min, max });
  const previous = useRef<CounterStage>(stage);
  const [message, setMessage] = useState("");

  useEffect(() => {
    if (previous.current === stage) return;
    const from = previous.current;
    previous.current = stage;
    if (stage === "short" && min !== undefined)
      setMessage(t("counterShort", { count: min - length }));
    else if (stage === "near" && max !== undefined)
      setMessage(t("counterNear", { count: max - length }));
    else if (stage === "over" && max !== undefined)
      setMessage(t("counterOver", { count: length - max }));
    else if (stage === "ok" && from === "short" && min !== undefined)
      setMessage(t("counterOk"));
    else if (!ANNOUNCED.has(stage)) setMessage("");
  }, [stage, length, min, max, t]);

  const over = stage === "over";
  return (
    <div id={id} className={cn("text-xs", className)}>
      <p
        aria-hidden
        className={cn(
          "tabular-nums",
          over ? "font-medium text-pk-danger" : "text-pk-ink-muted",
        )}
      >
        {max !== undefined
          ? t("counterOf", { count: length, max })
          : t("counterCount", { count: length })}
      </p>
      <p aria-live="polite" className="sr-only">
        {message}
      </p>
    </div>
  );
}

/**
 * Prompt 62 P1-32: the visible marker after a required field's label. It
 * is decorative (`aria-hidden`); the control carries `aria-required`, and
 * the form explains the marker once ("Fields marked * are required").
 */
export function RequiredMark({ className }: { className?: string }) {
  return (
    <span
      aria-hidden
      data-required-mark
      className={cn("ms-0.5 font-semibold text-pk-danger", className)}
    >
      *
    </span>
  );
}
