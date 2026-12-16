"use client";

import * as React from "react";

import type { Locale } from "@/lib/i18n/config";

import { SignInForm } from "./sign-in-form";
import { SignInSent } from "./sign-in-sent";
import {
  type SocialSignInConfig,
  SocialSignInSection,
} from "./social-sign-in-buttons";

/**
 * Body of the sign-in page card. After a link is sent the whole card swaps
 * to the "check your inbox" state in place; "Use a different email" swaps
 * back with the field focused. The server renders the heading, notes and
 * legal line so they stay in the initial HTML.
 */
export function SignInCard({
  locale,
  next,
  header,
  notes,
  social,
  legal,
}: {
  locale: Locale;
  next: string | null;
  header: React.ReactNode;
  notes?: React.ReactNode;
  social: SocialSignInConfig | null;
  legal: React.ReactNode;
}) {
  const [sentTo, setSentTo] = React.useState<string | null>(null);

  if (sentTo) {
    return (
      <SignInSent
        email={sentTo}
        locale={locale}
        next={next}
        onDifferentEmail={() => setSentTo(null)}
      />
    );
  }

  return (
    <div className="flex flex-col gap-6">
      {header}
      {notes}
      {social ? (
        <SocialSignInSection locale={locale} config={social} next={next} />
      ) : null}
      <div className="flex flex-col gap-4">
        <SignInForm
          locale={locale}
          next={next}
          onSent={setSentTo}
          // First visit and "Use a different email" both land on the field.
          autoFocus
        />
        {legal}
      </div>
    </div>
  );
}
