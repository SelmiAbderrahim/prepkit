"use client";

import { cn } from "@/lib/utils";
import { Check, Copy } from "lucide-react";
import { type ReactNode, useId, useState } from "react";

export function ListingSummary({
  text,
  prefix,
  moreLabel,
  lessLabel,
  lang,
}: {
  text: string;
  prefix?: ReactNode;
  moreLabel: string;
  lessLabel: string;
  lang?: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const id = useId();
  return (
    <div className="min-w-0">
      <p
        id={id}
        lang={lang}
        dir={lang ? "auto" : undefined}
        className={cn(
          "break-words text-sm leading-relaxed text-pk-ink-muted",
          !expanded && "line-clamp-3",
        )}
      >
        {prefix}
        {text}
      </p>
      <button
        type="button"
        aria-expanded={expanded}
        aria-controls={id}
        onClick={() => setExpanded(!expanded)}
        className={cn(
          "inline-flex min-h-11 min-w-11 items-center rounded-pk text-xs font-medium text-pk-accent-text hover:underline",
        )}
      >
        {expanded ? lessLabel : moreLabel}
      </button>
    </div>
  );
}

export function CopySourceVersion({
  version,
  copyLabel,
  copiedLabel,
  failedLabel,
}: {
  version: string;
  copyLabel: string;
  copiedLabel: string;
  failedLabel: string;
}) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  async function copy() {
    try {
      await navigator.clipboard.writeText(version);
      setState("copied");
    } catch {
      setState("failed");
    }
  }
  return (
    <span className="inline-flex shrink-0 items-center">
      <button
        type="button"
        onClick={copy}
        aria-label={copyLabel}
        title={copyLabel}
        className={cn(
          "inline-flex min-h-11 min-w-11 items-center justify-center rounded-pk text-pk-ink-muted hover:bg-pk-sunken hover:text-pk-ink",
        )}
      >
        {state === "copied" ? (
          <Check aria-hidden className="size-3.5" />
        ) : (
          <Copy aria-hidden className="size-3.5" />
        )}
      </button>
      <span role="status" className="sr-only">
        {state === "copied"
          ? copiedLabel
          : state === "failed"
            ? failedLabel
            : ""}
      </span>
    </span>
  );
}
