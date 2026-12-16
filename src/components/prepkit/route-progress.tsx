"use client";

import { usePathname, useSearchParams } from "next/navigation";
import * as React from "react";

import { cn } from "@/lib/utils";

/**
 * Global navigation feedback (prompt 62 P0-4). One module-level store says
 * whether a page change is in flight. It starts on a same-origin link click
 * or a GET form submit (listened for on `window` as soon as this module
 * loads, which is before React hydrates, so a click that forces early
 * hydration is still seen), or when code calls `startRouteProgress()`
 * before a scripted navigation. It ends when the pathname or query changes,
 * when a page comes back from the back/forward cache, or after a safety
 * timeout. A document navigation simply unloads the page with the bar on.
 */

type Phase = "idle" | "loading" | "done";

/** A navigation that never commits must not leave the bar on forever. */
export const ROUTE_PROGRESS_TIMEOUT_MS = 20_000;
/** How long the finished bar stays at full width before it hides. */
const DONE_MS = 200;

let phase: Phase = "idle";
let safety: ReturnType<typeof setTimeout> | undefined;
let doneTimer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();

function emit(next: Phase) {
  if (phase === next) return;
  phase = next;
  paintBars(next);
  for (const listener of listeners) listener();
}

/**
 * Mirror the phase onto the mounted bars at once. React renders the same
 * attributes a frame later; on a slow device that render alone can take
 * longer than the 100 ms feedback budget, so the bar must not wait for it.
 */
function paintBars(next: Phase) {
  if (typeof document === "undefined") return;
  for (const bar of document.querySelectorAll<HTMLElement>(
    "[data-pk-route-progress]",
  )) {
    bar.setAttribute("data-pk-route-progress", next);
    bar.classList.toggle("invisible", next === "idle");
    bar.classList.toggle("visible", next !== "idle");
  }
}

/** Show the bar now; a scripted navigation calls this before it starts. */
export function startRouteProgress() {
  clearTimeout(doneTimer);
  clearTimeout(safety);
  safety = setTimeout(finishRouteProgress, ROUTE_PROGRESS_TIMEOUT_MS);
  emit("loading");
}

/** Complete the bar (no-op when nothing is loading). */
export function finishRouteProgress() {
  clearTimeout(safety);
  if (phase !== "loading") return;
  emit("done");
  clearTimeout(doneTimer);
  doneTimer = setTimeout(() => emit("idle"), DONE_MS);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const getPhase = () => phase;
const getServerPhase = (): Phase => "idle";

/** True while a navigation is in flight. */
export function useRouteProgressActive(): boolean {
  return (
    React.useSyncExternalStore(subscribe, getPhase, getServerPhase) ===
    "loading"
  );
}

/** Same document, ignoring the fragment: no page change, no bar. */
function isSamePage(url: URL) {
  return (
    url.pathname === window.location.pathname &&
    url.search === window.location.search
  );
}

/** Exported for tests; production wiring is the module-level listener. */
export function navigationStartFromClick(event: MouseEvent): boolean {
  // `defaultPrevented` is not checked: next/link prevents the default to
  // run its own client navigation, which is exactly what should show.
  if (
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey
  )
    return false;
  const target = event.target;
  if (!(target instanceof Element)) return false;
  const anchor = target.closest("a[href]");
  if (!(anchor instanceof HTMLAnchorElement)) return false;
  if (anchor.target && anchor.target !== "_self") return false;
  if (anchor.hasAttribute("download")) return false;
  let url: URL;
  try {
    url = new URL(anchor.href, window.location.href);
  } catch {
    return false;
  }
  if (url.origin !== window.location.origin || isSamePage(url)) return false;
  return true;
}

/** Exported for tests: a GET form that the page did not handle itself. */
export function navigationStartFromSubmit(event: SubmitEvent): boolean {
  if (event.defaultPrevented) return false;
  const form = event.target;
  if (!(form instanceof HTMLFormElement)) return false;
  const submitter = event.submitter;
  const method = (
    submitter?.getAttribute("formmethod") ??
    form.getAttribute("method") ??
    "get"
  ).toLowerCase();
  if (method !== "get") return false;
  const target = submitter?.getAttribute("formtarget") ?? form.target;
  if (target && target !== "_self") return false;
  let url: URL;
  try {
    url = new URL(
      submitter?.getAttribute("formaction") ?? form.action,
      window.location.href,
    );
  } catch {
    return false;
  }
  return url.origin === window.location.origin;
}

declare global {
  interface Window {
    __pkRouteProgress?: boolean;
  }
}

if (typeof window !== "undefined" && !window.__pkRouteProgress) {
  window.__pkRouteProgress = true;
  // Clicks are taken in the capture phase, before next/link and the router
  // do their synchronous work, so the bar paints first. Submits use the
  // bubble phase on window, after React's root listeners, so a form a
  // component handles itself (preventDefault) is already marked.
  window.addEventListener(
    "click",
    (event) => {
      if (navigationStartFromClick(event)) startRouteProgress();
    },
    { capture: true },
  );
  window.addEventListener("submit", (event) => {
    if (navigationStartFromSubmit(event as SubmitEvent)) startRouteProgress();
  });
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) finishRouteProgress();
  });
}

/** Ends the bar when the URL the router renders changes. */
function RouteChangeEnd() {
  const pathname = usePathname();
  const search = useSearchParams()?.toString() ?? "";
  const first = React.useRef(true);
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs on URL change.
  React.useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    finishRouteProgress();
  }, [pathname, search]);
  return null;
}

/**
 * The top-of-page bar. Fixed and pointer-transparent, so it never shifts
 * layout; it grows from the inline start (right edge in Arabic). With
 * reduced motion it is a still, full-width bar. Mounted once per PrepKit
 * shell layout.
 */
export function RouteProgress({ label }: { label: string }) {
  const current = React.useSyncExternalStore(
    subscribe,
    getPhase,
    getServerPhase,
  );
  return (
    <>
      <div
        aria-hidden={current === "loading" ? undefined : true}
        role={current === "loading" ? "progressbar" : undefined}
        aria-label={current === "loading" ? label : undefined}
        data-pk-route-progress={current}
        className={cn(
          "pointer-events-none fixed inset-x-0 top-0 z-[200] h-[3px] overflow-hidden",
          current === "idle" ? "invisible" : "visible",
        )}
      >
        <div className="pk-route-progress h-full bg-pk-accent" />
      </div>
      <React.Suspense fallback={null}>
        <RouteChangeEnd />
      </React.Suspense>
    </>
  );
}

/**
 * Wraps a server-rendered result list. While a navigation is in flight it
 * is marked busy and dimmed, so a filter, sort, or page change shows on the
 * results themselves and not only in the top bar.
 */
export function PendingRegion({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  const pending = useRouteProgressActive();
  return (
    <div
      aria-busy={pending || undefined}
      data-pk-pending={pending ? "true" : "false"}
      className={cn(
        "min-w-0 motion-safe:transition-opacity motion-safe:duration-150 data-[pk-pending=true]:opacity-60",
        className,
      )}
    >
      {children}
    </div>
  );
}
