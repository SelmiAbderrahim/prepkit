import { ChevronDown } from "lucide-react";

/**
 * The one FAQ list for the home page and `/faq` (prompt 64 P0-2).
 *
 * Native `<details>`/`<summary>` in server HTML: every answer is in the DOM
 * and readable with JavaScript off, the browser announces the expanded
 * state and handles the keyboard, and the visible text is exactly what the
 * `FAQPage` structured data says (both come from the same array). Each
 * question stays an `h3` for heading navigation. The default marker is
 * replaced with a token-styled chevron.
 */
export function FaqAccordion({
  items,
  defaultOpen = null,
}: {
  items: readonly { id: string; question: string; answer: string }[];
  /** Item open on first render; none when omitted. */
  defaultOpen?: string | null;
}) {
  return (
    <div className="divide-y divide-pk-line border-y border-pk-line">
      {items.map((item) => (
        <details
          key={item.id}
          data-faq={item.id}
          open={item.id === defaultOpen || undefined}
          className="group"
        >
          <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 rounded-pk py-5 text-start text-base font-medium text-pk-ink transition-colors hover:text-pk-accent-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pk-accent sm:text-lg [&::-webkit-details-marker]:hidden">
            <h3 className="min-w-0 flex-1 text-[length:inherit] font-[inherit]">
              {item.question}
            </h3>
            <ChevronDown
              aria-hidden
              className="size-5 shrink-0 text-pk-ink-muted transition-transform duration-200 group-open:rotate-180 motion-reduce:transition-none"
            />
          </summary>
          <p className="pb-5 pe-10 text-pretty text-base leading-relaxed text-pk-ink-muted">
            {item.answer}
          </p>
        </details>
      ))}
    </div>
  );
}
