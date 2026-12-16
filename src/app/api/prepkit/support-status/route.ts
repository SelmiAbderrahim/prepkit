import { supportPublicId } from "@/lib/prepkit/support";
import { getServerSession } from "@/server/auth/session";
import { db } from "@/server/db/client";
import { supportTickets } from "@/server/db/schema";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const input = z.object({
  publicId: z.string().max(40),
});
const headers = {
  "Cache-Control": "private, no-store",
  "X-Robots-Tag": "noindex",
};
/** Minimal authenticated preflight lets middleware set 404 before RSC streams. */
export async function POST(request: Request) {
  try {
    const session = await getServerSession();
    if (!session)
      return Response.json(
        { authenticated: false, missing: false },
        { headers },
      );
    const parsed = input.safeParse(await request.json());
    if (!parsed.success) return new Response(null, { status: 400, headers });
    const id = supportPublicId.safeParse(parsed.data.publicId);
    if (!id.success)
      return Response.json({ authenticated: true, missing: true }, { headers });
    const [ticket] = await db
      .select({ id: supportTickets.id })
      .from(supportTickets)
      .where(
        and(
          eq(supportTickets.publicId, id.data),
          eq(supportTickets.userId, session.user.id),
        ),
      )
      .limit(1);
    return Response.json(
      { authenticated: true, missing: !ticket },
      { headers },
    );
  } catch {
    return new Response(null, { status: 503, headers });
  }
}
