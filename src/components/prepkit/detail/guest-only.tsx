"use client";

import type { ReactNode } from "react";

import { useMemberMode } from "./use-member";

/**
 * Prompt 62 P1-29: content offered to visitors only (the detail-page
 * newsletter box). It renders on the server and while the session loads,
 * so guests never see it pop in, and it is removed once the session shows
 * a signed-in member.
 */
export function GuestOnly({ children }: { children: ReactNode }) {
  return useMemberMode() === "member" ? null : <>{children}</>;
}
