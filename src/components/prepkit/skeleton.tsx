import { cn } from "@/lib/utils";

/** Decorative placeholder block; hidden from assistive technology. */
export function Skeleton({ className }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        "block animate-pulse rounded-pk bg-pk-sunken motion-reduce:animate-none",
        className,
      )}
    />
  );
}

/**
 * Loading region: one polite status message for screen readers plus the
 * visual skeleton rows. Use it inside `loading.tsx` boundaries.
 */
export function LoadingRegion({
  label,
  rows = 3,
  className,
}: {
  label: string;
  rows?: number;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col gap-4", className)} aria-busy="true">
      <p role="status" className="sr-only">
        {label}
      </p>
      <Skeleton className="h-8 w-2/3 max-w-sm" />
      {Array.from({ length: rows }, (_, index) => (
        <div
          // biome-ignore lint/suspicious/noArrayIndexKey: static decorative rows.
          key={index}
          className="flex flex-col gap-2 rounded-pk-lg border border-pk-line bg-pk-surface p-5 shadow-pk-sm"
        >
          <Skeleton className="h-5 w-1/2" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-4/5" />
        </div>
      ))}
    </div>
  );
}
