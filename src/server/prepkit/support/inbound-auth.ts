import { z } from "zod";

// Resend's Receiving API reports this separately from sender-controlled
// Authentication-Results headers. Its current SDK omits this response field.
// Missing or failed aligned evidence keeps the email in staff-only triage.
const authentication = z.object({
  authentication: z.object({
    spf: z.string(),
    dkim: z.string(),
    dmarc: z.literal("pass"),
  }),
});
export function authenticatedSupportSender(email: unknown): boolean {
  const parsed = authentication.safeParse(email);
  return (
    parsed.success &&
    (parsed.data.authentication.spf === "pass" ||
      parsed.data.authentication.dkim === "pass")
  );
}
