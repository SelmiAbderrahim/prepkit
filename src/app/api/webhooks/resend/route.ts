import { env } from "@/lib/env";
import { check } from "@/lib/rate-limit";
import { db } from "@/server/db/client";
import { verifySupportWebhook } from "@/server/email/support";
import { acceptSupportWebhook } from "@/server/prepkit/support/inbound";
import { z } from "zod";
export const runtime = "nodejs";
const received = z.object({
  type: z.literal("email.received"),
  data: z.object({ email_id: z.string().uuid() }),
});
export async function POST(request: Request) {
  if (env.SUPPORT_INBOUND_ENABLED !== "true")
    return new Response(null, { status: 404 });
  try {
    if (
      !(
        await check("support.webhook", "global", {
          limit: 600,
          windowMs: 60000,
        })
      ).ok
    )
      return new Response(null, {
        status: 429,
        headers: { "Retry-After": "60" },
      });
  } catch {
    return new Response(null, { status: 503 });
  }
  if (Number(request.headers.get("content-length")) > 65536)
    return new Response(null, { status: 413 });
  let event: unknown;
  try {
    const reader = request.body?.getReader();
    if (!reader) return new Response(null, { status: 400 });
    const parts: Uint8Array[] = [];
    let size = 0;
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 65536) {
        await reader.cancel();
        return new Response(null, { status: 413 });
      }
      parts.push(value);
    }
    event = verifySupportWebhook(
      Buffer.concat(parts).toString("utf8"),
      request.headers,
    );
  } catch {
    return new Response(null, { status: 400 });
  }
  const parsed = received.safeParse(event);
  if (!parsed.success)
    return new Response(null, {
      status:
        (event as { type?: string })?.type === "email.received" ? 400 : 200,
    });
  const eventId = request.headers.get("svix-id");
  if (!eventId || eventId.length > 250)
    return new Response(null, { status: 400 });
  try {
    await acceptSupportWebhook(db, eventId, parsed.data.data.email_id);
    return new Response(null, { status: 200 });
  } catch {
    return new Response(null, { status: 503 });
  }
}
