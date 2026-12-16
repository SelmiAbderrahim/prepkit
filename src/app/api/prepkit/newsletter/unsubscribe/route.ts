import { db } from "@/server/db/client";
import {
  NewsletterError,
  unsubscribeNewsletter,
} from "@/server/prepkit/newsletter";
import { verifyNewsletterToken } from "@/server/prepkit/newsletter-tokens";

/**
 * RFC 8058 one-click unsubscribe (prompt 41). Mail providers POST
 * `List-Unsubscribe=One-Click` to the URL in the `List-Unsubscribe` header.
 * The signed manage token is the only authority. The action is idempotent
 * and the response never reveals whether an address exists.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function empty(status: number): Response {
  return new Response(null, {
    status,
    headers: { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" },
  });
}

export async function POST(req: Request): Promise<Response> {
  const token = new URL(req.url).searchParams.get("token") ?? "";
  if (token.length < 20 || token.length > 512) return empty(400);
  if (!verifyNewsletterToken(token, "manage")) return empty(400);
  try {
    await unsubscribeNewsletter(db, token);
  } catch (error) {
    if (error instanceof NewsletterError) return empty(200);
    return empty(503);
  }
  return empty(200);
}

export function GET(): Response {
  return new Response(null, {
    status: 405,
    headers: { Allow: "POST", "Cache-Control": "no-store" },
  });
}
