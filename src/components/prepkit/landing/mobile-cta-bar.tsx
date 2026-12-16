"use client";

import { ArrowRight, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

import { PREPKIT_STORAGE_PREFIX } from "@/lib/prepkit/anonymous-state";
import { cn } from "@/lib/utils";

import { pkButtonVariants } from "../button";
import { useHeroCtaVisibility } from "./use-hero-cta";

const DISMISS_KEY = `${PREPKIT_STORAGE_PREFIX}landing.mobileCta.dismissed`;
/** A touch's click can follow its pointerup by a few hundred ms. */
const PRESS_SETTLE_MS = 400;

/**
 * Phone-only sticky "Start free" bar. It appears once the hero's buttons
 * have scrolled away, steps aside while any form field has focus (so it
 * never covers what someone is typing) and while the closing call to
 * action is on screen, and stays dismissed for the tab once closed. It
 * never reappears under a press that moves focus out of a field.
 */
export function MobileCtaBar({
  href,
  label,
  regionLabel,
  dismissLabel,
}: {
  href: string;
  label: string;
  regionLabel: string;
  dismissLabel: string;
}) {
  const hero = useHeroCtaVisibility();
  const [dismissed, setDismissed] = useState(true);
  const [typing, setTyping] = useState(false);
  const [finalInView, setFinalInView] = useState(false);

  useEffect(() => {
    try {
      setDismissed(window.sessionStorage.getItem(DISMISS_KEY) === "1");
    } catch {
      setDismissed(false);
    }
    const isField = (node: EventTarget | null) =>
      node instanceof HTMLElement &&
      (node.matches("input, textarea, select") || node.isContentEditable);
    // Pressing a control below a field blurs the field before the press
    // ends. Showing the bar at that moment would put it under the finger,
    // and the release would land on the bar instead of the control. So
    // during a press the bar only steps aside; it returns once the press
    // and its click are over.
    let pressing = false;
    let release: ReturnType<typeof setTimeout> | null = null;
    const sync = () => setTyping(isField(document.activeElement));
    const focusIn = (event: FocusEvent) => {
      if (isField(event.target)) setTyping(true);
      else if (!pressing) setTyping(false);
    };
    const focusOut = () => {
      if (!pressing) setTyping(false);
    };
    const pointerDown = () => {
      pressing = true;
      if (release) clearTimeout(release);
    };
    const pointerUp = () => {
      if (release) clearTimeout(release);
      release = setTimeout(() => {
        pressing = false;
        sync();
      }, PRESS_SETTLE_MS);
    };
    document.addEventListener("focusin", focusIn);
    document.addEventListener("focusout", focusOut);
    document.addEventListener("pointerdown", pointerDown, true);
    document.addEventListener("pointerup", pointerUp, true);
    document.addEventListener("pointercancel", pointerUp, true);
    const final = document.getElementById("pk-landing-final");
    const observer =
      final && typeof IntersectionObserver !== "undefined"
        ? new IntersectionObserver(([entry]) =>
            setFinalInView(Boolean(entry?.isIntersecting)),
          )
        : null;
    if (final) observer?.observe(final);
    return () => {
      document.removeEventListener("focusin", focusIn);
      document.removeEventListener("focusout", focusOut);
      document.removeEventListener("pointerdown", pointerDown, true);
      document.removeEventListener("pointerup", pointerUp, true);
      document.removeEventListener("pointercancel", pointerUp, true);
      if (release) clearTimeout(release);
      observer?.disconnect();
    };
  }, []);

  const shown = hero === "hidden" && !dismissed && !typing && !finalInView;

  return (
    <div
      role="region"
      aria-label={regionLabel}
      hidden={!shown}
      className={cn(
        "fixed inset-x-0 bottom-0 z-40 border-t border-pk-line bg-pk-surface/95 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur lg:hidden",
      )}
      data-mobile-cta
    >
      <div className="mx-auto flex max-w-md items-center gap-2">
        <Link
          prefetch={false}
          href={href}
          className={cn(
            pkButtonVariants({ variant: "primary", size: "lg" }),
            "flex-1",
          )}
        >
          {label}
          <ArrowRight aria-hidden className="rtl:rotate-180" />
        </Link>
        <button
          type="button"
          aria-label={dismissLabel}
          onClick={() => {
            setDismissed(true);
            try {
              window.sessionStorage.setItem(DISMISS_KEY, "1");
            } catch {
              // Private mode: dismissal lasts until reload.
            }
          }}
          className="inline-flex size-11 shrink-0 items-center justify-center rounded-pk text-pk-ink-muted hover:bg-pk-sunken hover:text-pk-ink"
        >
          <X aria-hidden className="size-5" />
        </button>
      </div>
    </div>
  );
}
