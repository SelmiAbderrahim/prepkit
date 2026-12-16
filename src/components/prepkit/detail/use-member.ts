"use client";

import { usePathname } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

import { useSession } from "@/lib/auth-client";
import type { Locale } from "@/lib/i18n/config";
import {
  GUEST_STATE_EVENT,
  type GuestStateRead,
  readGuestState,
  writeGuestState,
} from "@/lib/prepkit/guest-state";
import {
  PREPKIT_PATHS,
  authFlowHref,
  safeReturnPath,
} from "@/lib/prepkit/navigation";
import type { GuestState } from "@/lib/prepkit/roadmaps";

export type MemberMode = "loading" | "guest" | "member";

/**
 * Who is using the page. A failed session check falls back to guest mode,
 * which keeps work on this device instead of losing it.
 */
export function useMemberMode(): MemberMode {
  const session = useSession();
  // The server render and the first client render both say "loading", so
  // hydration matches whatever the session store resolves to later.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  if (!mounted || session.isPending) return "loading";
  return session.data?.user ? "member" : "guest";
}

/** Guest favorites and progress, kept in sync across leaves and tabs. */
export function useGuestState(): [
  GuestStateRead,
  (next: GuestState) => boolean,
] {
  const [read, setRead] = useState<GuestStateRead>({ kind: "unavailable" });
  useEffect(() => {
    const refresh = () => setRead(readGuestState());
    refresh();
    window.addEventListener(GUEST_STATE_EVENT, refresh);
    window.addEventListener("storage", refresh);
    return () => {
      window.removeEventListener(GUEST_STATE_EVENT, refresh);
      window.removeEventListener("storage", refresh);
    };
  }, []);
  const write = useCallback((next: GuestState) => writeGuestState(next), []);
  return [read, write];
}

/** Browser connectivity, so actions can say "offline" instead of failing. */
export function useOnline(): boolean {
  const [online, setOnline] = useState(true);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);
  return online;
}

/**
 * Sign-in link that returns to this detail page. `extra` adds a query flag
 * (for example, reopening the report form) to the return path.
 */
export function useSignInHref(
  locale: Locale,
  extra: Record<string, string> = {},
): string {
  const pathname = usePathname() ?? `/${locale}`;
  const text = new URLSearchParams(extra).toString();
  return authFlowHref(
    locale,
    PREPKIT_PATHS.signIn,
    safeReturnPath(`${pathname}${text ? `?${text}` : ""}`, locale),
  );
}
