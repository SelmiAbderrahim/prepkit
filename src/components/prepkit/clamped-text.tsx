"use client";

import { type ReactNode, useEffect, useId, useRef, useState } from "react";

import { cn } from "@/lib/utils";

/**
 * Prompt 66 5.2: a summary clamped to three lines with "Show more". The
 * full text is always in the HTML; the control appears only when the text
 * is actually cut.
 */
export function ClampedText({
  children,
  className,
  lang,
  dir,
  moreLabel,
  lessLabel,
}: {
  children: ReactNode;
  className?: string;
  lang?: string;
  dir?: "auto" | "ltr" | "rtl";
  moreLabel: string;
  lessLabel: string;
}) {
  const id = useId();
  const text = useRef<HTMLParagraphElement>(null);
  const [cut, setCut] = useState(false);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const element = text.current;
    if (!element || typeof ResizeObserver === "undefined") return;
    // The observer's first callback runs after layout, so measuring there
    // forces no extra reflow (a direct read here did, once per card).
    const check = () => setCut(element.scrollHeight - element.clientHeight > 1);
    const observer = new ResizeObserver(check);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return (
    <div className="space-y-0.5">
      <p
        id={id}
        ref={text}
        lang={lang}
        dir={dir}
        className={cn(className, !open && "line-clamp-3")}
        data-pk-card-summary
      >
        {children}
      </p>
      {cut || open ? (
        <button
          type="button"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen((value) => !value)}
          className="inline-flex min-h-11 items-center text-sm font-medium text-pk-accent-text underline underline-offset-4 hover:no-underline"
        >
          {open ? lessLabel : moreLabel}
        </button>
      ) : null}
    </div>
  );
}
