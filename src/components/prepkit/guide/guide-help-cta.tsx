"use client";

import { pkButtonVariants } from "@/components/prepkit/button";
// Prompt 71 P7.5: a help topic's call to action. The help pages render the same HTML for every visitor: the server
// draws the sign-in link (it returns to the live guide afterwards); after hydration a signed-in member sees "Show me
// in PrepKit" instead, the deep link that starts the live guide.
import { useSession } from "@/lib/auth-client";

export function GuideHelpCta({
  memberHref,
  signInHref,
  memberLabel,
  signInLabel,
}: {
  memberHref: string;
  signInHref: string;
  memberLabel: string;
  signInLabel: string;
}) {
  const session = useSession();
  const member = Boolean(session.data?.user);
  return (
    <a
      href={member ? memberHref : signInHref}
      className={pkButtonVariants({ variant: "primary" })}
      data-guide-help-cta={member ? "member" : "guest"}
    >
      {member ? memberLabel : signInLabel}
    </a>
  );
}
