"use client";

import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import Link from "next/link";

import type { Locale } from "@/lib/i18n/config";
import { keepOpenForGuide } from "@/lib/prepkit/guide/layer";
import { cn } from "@/lib/utils";

import { SignInForm } from "./sign-in-form";
import {
  type SocialSignInConfig,
  SocialSignInSection,
} from "./social-sign-in-buttons";

export type SignInDialogCopy = {
  title: string;
  body: string;
  close: string;
  fullPage: string;
};

/**
 * Contextual sign-in in place: the action that needs an account ("Save",
 * "Get my report") opens this dialog with copy for that action instead of
 * leaving the page. `next` carries the intent through the magic link, and
 * the full sign-in page stays one link away. Controlled, so a form can open
 * it after its own validation.
 */
export function SignInDialog({
  open,
  onOpenChange,
  locale,
  next,
  copy,
  fullPageHref,
  social,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  locale: Locale;
  next: string | null;
  copy: SignInDialogCopy;
  fullPageHref: string;
  /** Social sign-in, when any provider is configured. */
  social?: SocialSignInConfig | null;
}) {
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay
          data-pk-portal
          className="fixed inset-0 z-50 bg-pk-overlay/50 backdrop-blur-sm"
        />
        <DialogPrimitive.Content
          data-pk-portal
          // Prompt 71 P7.2: a press on the guide's card is not "outside".
          onInteractOutside={keepOpenForGuide}
          className={cn(
            "pk-root fixed inset-x-4 bottom-4 z-50 mx-auto flex max-h-[calc(100svh-2rem)] max-w-md flex-col gap-5 overflow-y-auto rounded-pk-xl border border-pk-line bg-pk-surface p-6 shadow-pk-md",
            "sm:inset-x-0 sm:bottom-auto sm:top-1/2 sm:-translate-y-1/2",
          )}
        >
          <div className="flex items-start justify-between gap-4">
            <div className="flex flex-col gap-1.5">
              <DialogPrimitive.Title className="text-lg font-semibold text-pk-ink">
                {copy.title}
              </DialogPrimitive.Title>
              <DialogPrimitive.Description className="text-sm text-pk-ink-muted">
                {copy.body}
              </DialogPrimitive.Description>
            </div>
            <DialogPrimitive.Close
              className="-me-2 -mt-2 inline-flex size-11 shrink-0 items-center justify-center rounded-pk text-pk-ink-muted hover:bg-pk-sunken hover:text-pk-ink"
              aria-label={copy.close}
            >
              <X aria-hidden className="size-5" />
            </DialogPrimitive.Close>
          </div>
          {social ? (
            <SocialSignInSection locale={locale} config={social} next={next} />
          ) : null}
          <SignInForm locale={locale} next={next} />
          <Link
            href={fullPageHref}
            prefetch={false}
            className="inline-flex min-h-11 items-center self-start text-sm text-pk-ink-muted underline underline-offset-4 hover:text-pk-ink"
          >
            {copy.fullPage}
          </Link>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
