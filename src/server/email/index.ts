import "server-only";

export { sendEmail, __setEmailClientForTesting } from "./pipeline";
export type { SendInput, SendResult } from "./pipeline";
export { __getEmailOutbox, __resetEmailOutbox } from "./outbox";
export type { OutboxEntry } from "./outbox";
export {
  createResendClient,
  createInMemoryClient,
} from "./client";
export type { ResendClient, ResendSendInput, ResendSendResult } from "./client";
export { renderMagicLink } from "./templates/magic-link";
export {
  renderNewsletterConfirmation,
  renderNewsletterIssue,
  renderNewsletterUnsubscribed,
} from "./templates/newsletter";
export {
  renderSubmissionDecision,
  renderSubmissionVerification,
} from "./templates/submission";
export { redact, maskEmail, urlOrigin } from "./redact";
export { stringsFor, emailStrings } from "./i18n";
export type { EmailStrings } from "./i18n";
