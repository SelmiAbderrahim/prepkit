"use client";

import { type ReactNode, useEffect, useRef } from "react";

/**
 * Writes the step whose block crosses the middle of the viewport to
 * `data-step` on its own element, so CSS can stage the sticky visual. The
 * server renders the last step, so without JS (and before hydration) the
 * visual is complete.
 */
export function StepObserver({
  steps,
  className,
  children,
}: {
  steps: number;
  className?: string;
  children: ReactNode;
}) {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const node = root.current;
    if (!node || typeof IntersectionObserver === "undefined") return;
    const blocks = Array.from(
      node.querySelectorAll<HTMLElement>("[data-how-step]"),
    );
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const step = Number(
            (entry.target as HTMLElement).dataset.howStep ?? steps,
          );
          node.dataset.step = String(step);
        }
      },
      { rootMargin: "-45% 0px -45% 0px" },
    );
    for (const block of blocks) observer.observe(block);
    const rect = node.getBoundingClientRect();
    // Above the section: start from the first step; below it: stay finished.
    if (rect.top > 0) node.dataset.step = "1";
    return () => observer.disconnect();
  }, [steps]);
  return (
    <div ref={root} data-step={steps} className={className}>
      {children}
    </div>
  );
}
