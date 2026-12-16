"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { Search } from "lucide-react";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";

import { keepOpenForGuide } from "@/lib/prepkit/guide/layer";
import { cn } from "@/lib/utils";

/**
 * Only the most recently mounted palette answers the shortcut, so a page
 * that renders two headers (or a remount) never opens two dialogs.
 */
const owners: string[] = [];

function isEditable(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.isContentEditable ||
    target.matches("input, textarea, select, [role='textbox']")
  );
}

/**
 * Prompt 62 P1-27: Apple platforms use ⌘K, everything else Ctrl K. Read
 * only after hydration (the server cannot know), from User-Agent Client
 * Hints where available.
 */
export function detectShortcutPlatform(
  nav: Pick<Navigator, "platform" | "userAgent"> & {
    userAgentData?: { platform?: string };
  },
): "mac" | "other" {
  const platform =
    nav.userAgentData?.platform || nav.platform || nav.userAgent || "";
  return /mac|iphone|ipad|ipod/i.test(platform) ? "mac" : "other";
}

function isShown(element: Element | null): element is HTMLElement {
  return (
    element instanceof HTMLElement &&
    element.isConnected &&
    element.getClientRects().length > 0
  );
}

/**
 * ⌘K / Ctrl+K (or "/") search from any page. The search form is a server
 * component passed as children, so the palette only owns open state, the
 * shortcut, and focus. The trigger is a labeled button for touch and
 * keyboard users; before hydration (or without JavaScript) it is a plain
 * link to the server-rendered search page carrying the current query.
 *
 * Prompt 61 P4.4: the shortcut is ignored while the visitor is editing
 * text elsewhere, focus returns to wherever it was when the palette opened,
 * and the current query is selected so it can be refined or replaced.
 */
export function CommandPalette({
  label,
  title,
  searchHref,
  variant = "compact",
  className,
  children,
}: {
  label: string;
  title: string;
  /** Server search page (with the current query) for the no-JS link. */
  searchHref: string;
  /** `field` looks like a search field on wide screens. */
  variant?: "compact" | "field";
  className?: string;
  children: ReactNode;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  // Unknown on the server and the first client render, so both agree.
  const [platform, setPlatform] = useState<"mac" | "other" | null>(null);
  const returnTo = useRef<Element | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const content = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setMounted(true);
    setPlatform(detectShortcutPlatform(navigator));
    owners.push(id);
    const onKey = (event: KeyboardEvent) => {
      if (owners.at(-1) !== id || event.defaultPrevented || event.isComposing)
        return;
      const inPalette =
        event.target instanceof Node &&
        Boolean(content.current?.contains(event.target));
      const typing = isEditable(event.target) && !inPalette;
      const combo =
        event.key.toLowerCase() === "k" &&
        (event.metaKey || event.ctrlKey) &&
        !event.altKey &&
        !event.shiftKey;
      if (typing || !(combo || (event.key === "/" && !inPalette))) return;
      event.preventDefault();
      setOpen((value) => {
        if (!value) returnTo.current = document.activeElement;
        return !value;
      });
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      owners.splice(owners.lastIndexOf(id), 1);
    };
  }, [id]);

  const triggerClass = cn(
    "inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-pk border border-pk-line bg-pk-sunken/60 px-3 text-sm text-pk-ink-muted transition-colors hover:border-pk-line-strong hover:text-pk-ink",
    variant === "field" && "md:w-full md:max-w-xl md:justify-start",
    className,
  );
  const triggerBody = (
    <>
      <Search aria-hidden className="size-4 shrink-0" />
      <span className="max-md:sr-only">{label}</span>
      {/* Fixed width, so the hint resolving after hydration moves nothing;
          until then the box is empty rather than guessing the platform. */}
      <kbd
        aria-hidden
        // Prompt 70 P3-1: key names read left to right in Arabic too.
        dir="ltr"
        data-pk-shortcut={platform ?? "pending"}
        className={cn(
          "ms-3 hidden w-14 shrink-0 justify-center rounded border border-pk-line font-pk-mono text-pk-xs text-pk-ink-faint md:inline-flex",
          variant === "field" && "md:ms-auto",
        )}
      >
        {platform === "mac" ? "⌘K" : platform === "other" ? "Ctrl K" : "\u00a0"}
      </kbd>
    </>
  );

  if (!mounted)
    return (
      <a href={searchHref} className={triggerClass} data-pk-palette-trigger>
        {triggerBody}
      </a>
    );

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (next) returnTo.current = document.activeElement;
        setOpen(next);
      }}
    >
      <Dialog.Trigger
        ref={trigger}
        className={triggerClass}
        data-pk-palette-trigger
      >
        {triggerBody}
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay
          data-pk-portal
          className="fixed inset-0 z-50 bg-pk-overlay/50 backdrop-blur-sm data-[state=open]:animate-in data-[state=open]:fade-in-0"
        />
        <Dialog.Content
          ref={content}
          data-pk-portal
          // Prompt 71 P7.2: a press on the guide's card is not "outside".
          onInteractOutside={keepOpenForGuide}
          data-pk-palette
          className="pk-root fixed inset-x-4 top-[12vh] z-50 mx-auto max-w-xl rounded-pk-xl border border-pk-line-strong bg-pk-raised p-4 shadow-pk-lg data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 sm:p-5"
          onOpenAutoFocus={(event) => {
            const input =
              content.current?.querySelector<HTMLInputElement>(
                "input[name='q']",
              );
            if (!input) return;
            event.preventDefault();
            input.focus();
            input.select();
          }}
          onCloseAutoFocus={(event) => {
            // The trigger may be hidden at this width (or the shortcut was
            // used from elsewhere): go back to where the visitor was.
            // Prompt 70 P3-6: opened by shortcut with nothing focused (the
            // body), focus goes to the header search button.
            const previous =
              returnTo.current === document.body ||
              returnTo.current === document.documentElement
                ? null
                : returnTo.current;
            const target = [previous, trigger.current].find(isShown);
            returnTo.current = null;
            if (!target) return;
            event.preventDefault();
            target.focus();
          }}
        >
          <Dialog.Title className="sr-only">{title}</Dialog.Title>
          <Dialog.Description className="sr-only">{label}</Dialog.Description>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
