/**
 * Keyboard bypass link (WCAG 2.4.1). Visible only on focus; logical
 * positioning keeps it at the inline start in RTL.
 */
export function SkipToContent({ label }: { label: string }) {
  return (
    <a
      href="#main-content"
      // Prompt 70 P3-6: centred at the top, above the sticky header and clear
      // of the logo at the inline start, with its own padding. A phone header
      // has no free space beside the logo, so there it sits just below it.
      className="sr-only z-[100] inline-flex min-h-11 min-w-11 items-center rounded-pk bg-pk-accent px-4 py-2 text-sm font-medium text-pk-accent-ink shadow-pk-md focus-visible:not-sr-only focus-visible:fixed focus-visible:start-1/2 focus-visible:top-[4.5rem] sm:focus-visible:top-2 focus-visible:-translate-x-1/2 rtl:focus-visible:translate-x-1/2"
    >
      {label}
    </a>
  );
}
