"use client";

import { messageErrorHandlers } from "@/lib/i18n/message-errors";
import { pinLatinDigits } from "@/lib/i18n/pin-latin-digits";
import { NextIntlClientProvider } from "next-intl";
import type { ComponentProps } from "react";

import { ThemeProvider } from "next-themes";

// Before anything hydrates: every client message renders below this module.
if (typeof window !== "undefined") pinLatinDigits();

export function Providers({
  children,
  nonce,
}: {
  children: React.ReactNode;
  /**
   * The request's CSP nonce, handed down from `src/app/[locale]/layout.tsx`.
   *
   * `next-themes` writes the theme class onto `<html>` from an inline script
   * that must run before first paint — that is the whole point of it, and it
   * is the one inline script in the tree Next does not stamp for us. Without
   * the nonce the strict `script-src` blocks it and every visitor gets a flash
   * of the wrong theme. `next-themes` also uses the value for the `<style>`
   * element `disableTransitionOnChange` injects.
   */
  nonce?: string;
}) {
  return (
    <ThemeProvider
      attribute="class"
      defaultTheme="system"
      enableSystem
      disableTransitionOnChange
      nonce={nonce}
    >
      {children}
    </ThemeProvider>
  );
}

/**
 * Dedicated client entry so the root catalog does not pull in page
 * bundles. `strict` comes from the server (`strictMessagesEnabled`), because a
 * client bundle cannot read the runtime `CI` flag: tests and CI throw on a
 * missing key, production renders a fallback.
 */
export function ClientMessages({
  strict = false,
  ...props
}: ComponentProps<typeof NextIntlClientProvider> & { strict?: boolean }) {
  return (
    <NextIntlClientProvider {...messageErrorHandlers(strict)} {...props} />
  );
}
