/**
 * Prompt 61 P2.10: a static placeholder shaped like the first setup step
 * (four-step progress bar, mode cards, style control and one action). It replaces a fixed 90rem reservation that left a large empty gap
 * on phones. No hooks, so the server route uses it as its Suspense fallback
 * and the client loader uses it while the practice bundle loads. No
 * animation, so reduced-motion preferences need no special case.
 */
export function PracticeSkeleton({ label }: { label: string }) {
  const bar = "rounded-pk bg-pk-sunken";
  return (
    <div className="space-y-5 pb-6" data-practice-skeleton>
      <p role="status" className="sr-only">
        {label}
      </p>
      <div aria-hidden className="space-y-5">
        <div className="space-y-4">
          <div className={`h-7 w-56 max-w-full ${bar}`} />
          <ol className="grid grid-cols-4 gap-2">
            {[0, 1, 2, 3].map((index) => (
              <li
                key={index}
                className="flex min-h-14 flex-col items-center gap-3 rounded-pk border border-pk-line px-3 py-2"
                data-practice-skeleton-step
              >
                <span className="size-7 shrink-0 rounded-full bg-pk-sunken" />
                <span className="h-4 w-28 max-w-full rounded-pk bg-pk-sunken" />
              </li>
            ))}
          </ol>
          <div className="space-y-4 border-t border-pk-line pt-4">
            <div className={`h-6 w-40 max-w-full ${bar}`} />
            <div className="space-y-2" data-practice-skeleton-field>
              <div className={`h-5 w-32 ${bar}`} />
              <div className="grid grid-cols-2 gap-3">
                {[0, 1, 2, 3].map((index) => (
                  <div key={index} className={`h-28 ${bar}`} />
                ))}
              </div>
            </div>
            <div className="space-y-2" data-practice-skeleton-field>
              <div className={`h-5 w-48 max-w-full ${bar}`} />
              <div className={`h-11 w-full ${bar}`} />
              <div className={`h-11 w-full ${bar}`} />
            </div>
            <div className={`h-11 w-48 max-w-full ${bar}`} />
          </div>
        </div>
      </div>
    </div>
  );
}
