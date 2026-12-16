"use client";

import * as React from "react";

import {
  clearAnonymousState,
  saveAnonymousState,
} from "@/lib/prepkit/anonymous-state";

/**
 * Keeps the latest search (text and filters, already public in the URL) on
 * this device so it can be resumed after sign-in or session expiry.
 */
export function RememberSearch({ href }: { href: string | null }) {
  React.useEffect(() => {
    if (href) saveAnonymousState("searchFilters", { href });
    else clearAnonymousState("searchFilters");
  }, [href]);
  return null;
}
