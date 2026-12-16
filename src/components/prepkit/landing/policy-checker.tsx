"use client";

import { ExternalLink } from "lucide-react";
import { useId, useMemo, useState } from "react";

import type { LandingPolicyStatus } from "@/lib/prepkit/landing";
import { cn } from "@/lib/utils";

export type PolicyCheckerRow = {
  name: string;
  status: LandingPolicyStatus;
  sourceHref: string | null;
  /**
   * Prompt 62 P1-31: two different dates, each with its own label, already
   * localized on the server: when the employer's source was published
   * ("Source dated 22 Apr 2026" or "The source has no date") and when
   * PrepKit last checked it ("Last checked 25 Sep 2026").
   */
  sourceDated: string | null;
  lastChecked: string | null;
  /**
   * Prompt 70 P3-10: past its register review window (`isPolicyStale`), so
   * the last-checked date carries "may be out of date".
   */
  stale?: boolean;
};

const TONE: Record<LandingPolicyStatus, string> = {
  yes: "border-pk-success/40 bg-pk-success-soft text-pk-success",
  some_rounds: "border-pk-warning/40 bg-pk-warning-soft text-pk-warning",
  no: "border-pk-danger/40 bg-pk-danger-soft text-pk-danger",
  unknown: "border-pk-line-strong bg-pk-raised text-pk-ink-muted",
};

const DOT: Record<LandingPolicyStatus, string> = {
  yes: "bg-pk-success",
  some_rounds: "bg-pk-warning",
  no: "bg-pk-danger",
  unknown: "bg-pk-ink-faint",
};

/**
 * Type a company, see its recorded rule on AI use in interviews. Matches
 * by name prefix over the approved rows the server passed in; the first
 * row is shown before anyone types, so the server markup is a real
 * verdict. A stale or unverified row arrives as `unknown`.
 */
export function PolicyChecker({
  rows,
  labels,
}: {
  rows: readonly PolicyCheckerRow[];
  labels: {
    input: string;
    placeholder: string;
    none: string;
    source: string;
    status: Record<LandingPolicyStatus, string>;
    /** Prompt 70 P3-10: "This policy may be out of date." */
    stale?: string;
  };
}) {
  const id = useId();
  const [query, setQuery] = useState("");
  const match = useMemo(() => {
    const q = query.trim().toLocaleLowerCase();
    if (!q) return rows[0] ?? null;
    return (
      rows.find((row) => row.name.toLocaleLowerCase().startsWith(q)) ??
      rows.find((row) => row.name.toLocaleLowerCase().includes(q)) ??
      null
    );
  }, [query, rows]);

  return (
    <div>
      <label htmlFor={`${id}-q`} className="sr-only">
        {labels.input}
      </label>
      <input
        id={`${id}-q`}
        type="search"
        list={`${id}-names`}
        autoComplete="off"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder={labels.placeholder}
        className="h-11 w-full rounded-pk border border-pk-line-strong bg-pk-sunken px-3 text-base text-pk-ink placeholder:text-pk-ink-faint"
      />
      <datalist id={`${id}-names`}>
        {rows.map((row) => (
          <option key={row.name} value={row.name} />
        ))}
      </datalist>
      <output
        htmlFor={`${id}-q`}
        aria-live="polite"
        className="mt-3 flex min-h-11 flex-wrap items-center gap-x-3 gap-y-2"
      >
        {match ? (
          <>
            <span lang="en" dir="ltr" className="font-medium text-pk-ink">
              {match.name}
            </span>
            <span
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-pk-xs font-medium",
                TONE[match.status],
              )}
            >
              <span
                aria-hidden
                className={cn("size-1.5 rounded-full", DOT[match.status])}
              />
              {labels.status[match.status]}
            </span>
            {match.sourceHref ? (
              <a
                href={match.sourceHref}
                target="_blank"
                rel="noopener noreferrer nofollow"
                className="inline-flex min-h-11 items-center gap-1 text-pk-xs text-pk-accent-text underline-offset-4 hover:underline"
              >
                {labels.source}
                <ExternalLink aria-hidden className="size-3" />
              </a>
            ) : null}
            {match.sourceDated || match.lastChecked ? (
              <span className="text-pk-xs text-pk-ink-muted" data-policy-dates>
                {[match.sourceDated, match.lastChecked]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
            ) : null}
            {match.stale && labels.stale ? (
              <span
                className="text-pk-xs font-medium text-pk-warning"
                data-policy-stale
              >
                {labels.stale}
              </span>
            ) : null}
          </>
        ) : (
          <span className="text-sm text-pk-ink-muted">{labels.none}</span>
        )}
      </output>
    </div>
  );
}
