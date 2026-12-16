"use client";

import { PanelLeftClose, PanelLeftOpen } from "lucide-react";
import * as React from "react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";

import { SIDEBAR_COLLAPSED_KEY } from "@/lib/prepkit/shell";
import { cn } from "@/lib/utils";

import { ClientButton } from "../hydration";
import { PkTooltip } from "../tooltip";

/** Tailwind `lg`: the sidebar only exists from here up. */
const DESKTOP_QUERY = "(min-width: 1024px)";
const ONE_YEAR_SECONDS = 60 * 60 * 24 * 365;

type SidebarState = { collapsed: boolean };

/** Null outside the desktop sidebar, such as in the mobile drawer. */
const SidebarContext = createContext<SidebarState | null>(null);

/**
 * Stores the choice in a cookie, so the server renders the right width on
 * the next request, and in localStorage, which restores it if the cookie
 * is cleared on its own.
 */
function persist(collapsed: boolean) {
  const value = collapsed ? "1" : "0";
  try {
    localStorage.setItem(SIDEBAR_COLLAPSED_KEY, value);
  } catch {
    // Storage can be blocked; the cookie still carries the choice.
  }
  const secure = window.location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${SIDEBAR_COLLAPSED_KEY}=${value}; Path=/; Max-Age=${ONE_YEAR_SECONDS}; SameSite=Lax${secure}`;
}

function isEditable(target: EventTarget | null) {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable ||
      target.closest("input, textarea, select") !== null)
  );
}

/**
 * Desktop member sidebar that collapses to an icon rail. The server reads
 * the cookie and passes `initialCollapsed`, so the first paint already has
 * the right width. Ctrl/Cmd+B toggles it outside text fields. Labels stay
 * in the DOM as screen-reader text while collapsed.
 */
export function MemberSidebar({
  initialCollapsed,
  brand,
  collapseLabel,
  expandLabel,
  children,
}: {
  initialCollapsed: boolean;
  /**
   * The page direction. Tooltips read the computed direction of their
   * trigger, so this is informational for callers.
   */
  dir: "ltr" | "rtl";
  brand: React.ReactNode;
  collapseLabel: string;
  expandLabel: string;
  children: React.ReactNode;
}) {
  const id = useId();
  const [collapsed, setCollapsed] = useState(initialCollapsed);
  const firstRender = useRef(true);
  const toggle = useCallback(() => setCollapsed((value) => !value), []);

  useEffect(() => {
    const hasCookie = document.cookie
      .split("; ")
      .some((entry) => entry.startsWith(`${SIDEBAR_COLLAPSED_KEY}=`));
    if (hasCookie) return;
    let stored: string | null = null;
    try {
      stored = localStorage.getItem(SIDEBAR_COLLAPSED_KEY);
    } catch {
      return;
    }
    if (stored === "1" || stored === "0") setCollapsed(stored === "1");
  }, []);

  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    persist(collapsed);
  }, [collapsed]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.key.toLowerCase() !== "b" ||
        !(event.metaKey || event.ctrlKey) ||
        event.altKey ||
        event.shiftKey ||
        isEditable(event.target) ||
        !window.matchMedia(DESKTOP_QUERY).matches
      )
        return;
      event.preventDefault();
      toggle();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [toggle]);

  const label = collapsed ? expandLabel : collapseLabel;
  const Icon = collapsed ? PanelLeftOpen : PanelLeftClose;

  return (
    <SidebarContext.Provider value={{ collapsed }}>
      <aside
        id={id}
        data-pk-sidebar
        data-collapsed={collapsed}
        className={cn(
          "group/sidebar sticky top-0 hidden h-screen shrink-0 flex-col gap-5 overflow-y-auto overflow-x-hidden border-e border-pk-line bg-pk-surface px-3 py-3 transition-[width] duration-200 ease-out motion-reduce:transition-none lg:flex",
          collapsed ? "w-[72px]" : "w-64",
        )}
      >
        <div className="flex items-center gap-1 group-data-[collapsed=true]/sidebar:flex-col">
          {brand}
          <SidebarTip
            label={label}
            className="ms-auto grid group-data-[collapsed=true]/sidebar:ms-0"
          >
            <ClientButton
              onClick={toggle}
              aria-label={label}
              aria-expanded={!collapsed}
              aria-controls={id}
              aria-keyshortcuts="Control+B Meta+B"
              className="inline-flex size-11 shrink-0 items-center justify-center rounded-pk text-pk-ink-muted transition-colors duration-150 hover:bg-pk-sunken hover:text-pk-ink motion-reduce:transition-none"
            >
              <Icon aria-hidden className="size-5 rtl:-scale-x-100" />
            </ClientButton>
          </SidebarTip>
        </div>
        {children}
      </aside>
    </SidebarContext.Provider>
  );
}

/**
 * Prompt 62 P2-10: while the sidebar is collapsed, an icon-only control
 * gets `aria-label={label}` and the shared tooltip (SF.3) at the inline
 * end of the rail, on hover, keyboard focus and tap. The tip renders in a
 * fixed portal beside the control, so the scrolling rail cannot clip it
 * and the sticky header cannot cover it; it closes on scroll, Escape and
 * a press elsewhere. It is the visible form of the control's name, not a
 * second description. Expanded, the visible label names the control and
 * the tip is off; the tree stays the same in both states so a toggle never
 * remounts the focused control. Outside the sidebar it renders the child
 * as is.
 */
export function SidebarTip({
  label,
  className = "grid",
  children,
}: {
  label: string;
  /** Wrapper classes; the default stretches the child like a block. */
  className?: string;
  children: React.ReactElement;
}) {
  const sidebar = useContext(SidebarContext);
  if (!sidebar) return children;
  const child = sidebar.collapsed
    ? React.cloneElement(
        children as React.ReactElement<{ "aria-label"?: string }>,
        {
          "aria-label": label,
        },
      )
    : children;
  return (
    <PkTooltip
      content={label}
      side="end"
      portal
      // Clear of the rail: its 12px padding plus the 8px tooltip gap.
      offset={20}
      label
      disabled={!sidebar.collapsed}
      wrapperClassName={className}
    >
      {child}
    </PkTooltip>
  );
}
