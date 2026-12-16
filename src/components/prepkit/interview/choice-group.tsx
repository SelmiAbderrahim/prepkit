"use client";

import { cn } from "@/lib/utils";
import { Check } from "lucide-react";
import { type ReactNode, useId, useRef } from "react";

/** Native radios with a single tab stop, wrapping keys and logical RTL arrows. */
export function ChoiceGroup<T extends string>({
  label,
  value,
  onChange,
  choices,
  segmented = false,
}: {
  label: string;
  value: T;
  onChange: (value: T) => void;
  choices: { value: T; title: string; hint: string; icon: ReactNode }[];
  segmented?: boolean;
}) {
  const name = useId();
  const group = useRef<HTMLFieldSetElement>(null);
  return (
    <fieldset
      ref={group}
      role="radiogroup"
      aria-label={label}
      className="min-w-0 space-y-3"
    >
      <legend className="mb-2 font-medium">{label}</legend>
      <div
        className={cn(
          "grid gap-3",
          segmented ? "grid-cols-1 min-[400px]:grid-cols-3" : "sm:grid-cols-2",
        )}
      >
        {choices.map((choice, index) => (
          <label
            key={choice.value}
            className={cn(
              "relative flex min-w-0 cursor-pointer flex-col gap-2 rounded-pk-lg border border-pk-line bg-pk-surface p-4 pe-10 transition-colors duration-150 ease-out hover:border-pk-line-strong hover:bg-pk-raised has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-pk-focus has-[:checked]:border-pk-accent has-[:checked]:bg-pk-accent-soft has-[:checked]:shadow-[inset_0_0_0_1px_hsl(var(--pk-accent))] motion-reduce:transition-none",
              segmented &&
                "flex-row flex-wrap items-center gap-2 p-3 pe-10 text-start min-[400px]:flex-col min-[400px]:items-start",
            )}
          >
            <input
              className="sr-only"
              type="radio"
              name={name}
              value={choice.value}
              checked={value === choice.value}
              tabIndex={value === choice.value ? 0 : -1}
              aria-label={choice.title}
              onChange={() => onChange(choice.value)}
              onKeyDown={(event) => {
                const rtl =
                  group.current &&
                  getComputedStyle(group.current).direction === "rtl";
                let next: number;
                if (event.key === "Home") next = 0;
                else if (event.key === "End") next = choices.length - 1;
                else if (
                  ["ArrowRight", "ArrowLeft", "ArrowDown", "ArrowUp"].includes(
                    event.key,
                  )
                ) {
                  const forward =
                    event.key === "ArrowDown" ||
                    event.key === (rtl ? "ArrowLeft" : "ArrowRight");
                  next =
                    (index + (forward ? 1 : -1) + choices.length) %
                    choices.length;
                } else return;
                event.preventDefault();
                const choice = choices[next];
                if (!choice) return;
                onChange(choice.value);
                group.current
                  ?.querySelectorAll<HTMLInputElement>('input[type="radio"]')
                  [next]?.focus();
              }}
            />
            <span
              aria-hidden
              className={
                segmented ? "text-xl" : "text-pk-accent-text [&>svg]:size-6"
              }
            >
              {choice.icon}
            </span>
            <span className="text-sm font-semibold">{choice.title}</span>
            <span className="text-xs text-pk-ink-muted">{choice.hint}</span>
            {/* P1-16: one selected style (accent border plus check) for
                every choice card, including the interviewer style. */}
            {value === choice.value ? (
              <span
                aria-hidden
                className="absolute end-3 top-3 flex size-5 items-center justify-center rounded-full bg-pk-accent text-pk-accent-ink"
              >
                <Check className="size-3.5" strokeWidth={3} />
              </span>
            ) : null}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/**
 * P1-17: one pressed style for every chip (role suggestions and "No
 * company"): accent border, soft accent fill and a check, with
 * `aria-pressed` carrying the state.
 */
export const practiceChipClass =
  "rounded-full px-3 text-xs aria-pressed:border-pk-accent aria-pressed:bg-pk-accent-soft aria-pressed:text-pk-accent-text";

export function PracticeChipCheck({ pressed }: { pressed: boolean }) {
  return pressed ? <Check aria-hidden strokeWidth={3} /> : null;
}
