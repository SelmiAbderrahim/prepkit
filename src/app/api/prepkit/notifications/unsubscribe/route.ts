import { NextResponse } from "next/server";

import { parseLocale } from "@/lib/i18n/config";
import { absoluteSiteUrl } from "@/lib/seo/site";
import { db } from "@/server/db/client";
import { verifyNotificationToken } from "@/server/prepkit/notification-tokens";
import { unsubscribeNotifications } from "@/server/prepkit/notifications";

/**
 * One-click unsubscribe for notification email (prompt 67). Mail providers
 * POST here (RFC 8058); the page linked in the email posts the same token
 * with `page=1` and is sent back to itself. The signed token is the only
 * authority: no session is read. It can only turn one category off.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const HEADERS = {
  "Cache-Control": "no-store",
  "Referrer-Policy": "no-referrer",
};
const empty = (status: number) =>
  new Response(null, { status, headers: HEADERS });

export async function POST(req: Request): Promise<Response> {
  const token = new URL(req.url).searchParams.get("token") ?? "";
  const form = await req.formData().catch(() => null);
  const fromPage = form?.get("page") === "1";
  const locale = parseLocale(String(form?.get("locale") ?? ""));
  const back = (state: "done" | "invalid" | "error") =>
    NextResponse.redirect(
      absoluteSiteUrl(`/${locale}/notifications/unsubscribe?state=${state}`),
      { status: 303, headers: HEADERS },
    );
  const payload = verifyNotificationToken(token);
  if (!payload) return fromPage ? back("invalid") : empty(400);
  try {
    await unsubscribeNotifications(db, payload.s, payload.c);
  } catch {
    return fromPage ? back("error") : empty(503);
  }
  return fromPage ? back("done") : empty(200);
}

export function GET(): Response {
  return new Response(null, {
    status: 405,
    headers: { Allow: "POST", "Cache-Control": "no-store" },
  });
}
