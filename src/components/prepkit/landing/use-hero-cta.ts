"use client";

import { useEffect, useState } from "react";

/** The element the persistent calls to action watch (the hero's buttons). */
export const HERO_CTA_ID = "pk-hero-cta";

/**
 * "hidden" once the hero's call to action has scrolled out of view, so the
 * sticky header and the mobile bar can take over; "none" on pages without
 * one. Starts as "visible" so the server markup and first paint agree.
 */
export function useHeroCtaVisibility(): "visible" | "hidden" | "none" {
  const [state, setState] = useState<"visible" | "hidden" | "none">("visible");
  useEffect(() => {
    const target = document.getElementById(HERO_CTA_ID);
    if (!target || typeof IntersectionObserver === "undefined") {
      setState(target ? "visible" : "none");
      return;
    }
    const observer = new IntersectionObserver(
      ([entry]) => setState(entry?.isIntersecting ? "visible" : "hidden"),
      { rootMargin: "-64px 0px 0px 0px" },
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, []);
  return state;
}
