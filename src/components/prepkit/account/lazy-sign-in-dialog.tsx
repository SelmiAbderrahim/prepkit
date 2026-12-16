"use client";

import dynamic from "next/dynamic";

/**
 * The sign-in dialog, fetched on first open. It pulls in the auth client
 * and the dialog primitive, which a landing visitor who never clicks
 * "Save" or "Get my report" should not download or parse up front.
 * Callers mount it only while it is open.
 */
const loadSignInDialog = () =>
  import("./sign-in-dialog").then((module) => module.SignInDialog);

export const LazySignInDialog = dynamic(loadSignInDialog, { ssr: false });

/**
 * Starts fetching the dialog chunk early (a focused answer field), and lets
 * a caller wait for it so its button can show a busy state meanwhile.
 */
export function preloadSignInDialog(): Promise<unknown> {
  return loadSignInDialog();
}
