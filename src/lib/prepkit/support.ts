import { z } from "zod";
export const SUPPORT_CATEGORIES = [
  "account",
  "content_issue",
  "bug",
  "feature_request",
  "other",
] as const;
export const SUPPORT_STATUSES = [
  "open",
  "awaiting_staff",
  "awaiting_member",
  "resolved",
  "closed",
] as const;
export const SUPPORT_PRIORITIES = ["low", "normal", "high"] as const;
export type SupportStatus = (typeof SUPPORT_STATUSES)[number];
export const supportPublicId = z
  .string()
  .regex(/^PK-[A-F0-9]{6,12}$/i)
  .transform((value) => value.toUpperCase());
/**
 * Length rules shared by the server schemas and the member form (prompt 62
 * P1-20), so the hints, counters and client checks never drift from what
 * the server accepts. Lengths are counted after trimming.
 */
export const SUPPORT_SUBJECT_MIN = 5;
export const SUPPORT_SUBJECT_MAX = 120;
export const SUPPORT_MESSAGE_MIN = 20;
export const SUPPORT_REPLY_MIN = 1;
export const SUPPORT_BODY_MAX = 5000;
export const supportRequest = z.object({ requestId: z.string().uuid() });
export const supportBody = z
  .string()
  .transform((s) => stripSupportControls(s).trim())
  .pipe(z.string().min(SUPPORT_REPLY_MIN).max(SUPPORT_BODY_MAX));
export const supportCreate = supportRequest.extend({
  subject: z
    .string()
    .trim()
    .min(SUPPORT_SUBJECT_MIN)
    .max(SUPPORT_SUBJECT_MAX)
    .refine((s) =>
      Array.from(s).every(
        (char) => char.charCodeAt(0) >= 32 && char.charCodeAt(0) !== 127,
      ),
    ),
  category: z.enum(SUPPORT_CATEGORIES),
  body: supportBody.refine((s) => s.length >= SUPPORT_MESSAGE_MIN),
  locale: z.enum(["en", "es", "fr", "de", "ar", "ru", "zh", "ja"]),
});
export const supportReply = supportRequest.extend({
  publicId: supportPublicId,
  body: supportBody,
});
export function supportStatusAfter(
  status: SupportStatus,
  author: "member" | "staff",
): SupportStatus {
  if (status === "closed") throw new Error("closed");
  return author === "member" ? "awaiting_staff" : "awaiting_member";
}
export function parseSupportToken(subject: string): string | null {
  return subject.match(/\[(PK-[A-F0-9]{6,12})\]/i)?.[1]?.toUpperCase() ?? null;
}
export function extractSupportReply(text: string): string {
  const lines = text.slice(0, 100_000).replace(/\r\n/g, "\n").split("\n");
  const kept: string[] = [];
  for (const line of lines) {
    if (
      /^(On .+wrote:|Le .+écrit\s?:|Am .+schrieb|El .+escribió:|Il .+scritto:|在.+写道|.*さんは書きました|.*писал\(а\):|--\s*$|-{2,}\s*(Original Message|Forwarded message)|_{5,}|Sent from my )/i.test(
        line.trim(),
      )
    )
      break;
    if (!/^\s*>/.test(line)) kept.push(line);
  }
  return stripSupportControls(kept.join("\n")).trim().slice(0, 5000);
}
export function normalizedHeaders(headers: Record<string, string>) {
  return Object.fromEntries(
    Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]),
  );
}
export function supportEmailIsAutomatic(
  headers: Record<string, string>,
): boolean {
  const h = normalizedHeaders(headers);
  return Boolean(
    (h["auto-submitted"] && h["auto-submitted"].toLowerCase() !== "no") ||
      h["x-autoreply"] ||
      h["x-autorespond"] ||
      /^(bulk|junk|list)$/i.test(h.precedence ?? ""),
  );
}
export function supportReferences(headers: Record<string, string>): string[] {
  const h = normalizedHeaders(headers);
  const immediate = h["in-reply-to"]?.match(/<[^<>\s]{1,250}>/g) ?? [];
  const history = h.references?.match(/<[^<>\s]{1,250}>/g) ?? [];
  return [...new Set([...immediate, ...history.reverse()])].slice(0, 30);
}

export function supportShouldClose(
  status: SupportStatus,
  lastMessageAt: Date,
  now: Date,
): boolean {
  return (
    (status === "resolved" || status === "awaiting_member") &&
    now.getTime() - lastMessageAt.getTime() >= 14 * 24 * 60 * 60 * 1000
  );
}

export function stripSupportControls(value: string): string {
  return Array.from(value)
    .filter((char) => {
      const code = char.charCodeAt(0);
      return (
        code === 9 || code === 10 || code === 13 || (code >= 32 && code !== 127)
      );
    })
    .join("");
}
