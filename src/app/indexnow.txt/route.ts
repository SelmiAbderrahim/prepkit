import { env } from "@/lib/env";
export const dynamic = "force-dynamic";
export function GET() {
  return new Response(env.PREPKIT_INDEXNOW_KEY ?? null, {
    status: env.PREPKIT_INDEXNOW_KEY ? 200 : 404,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Robots-Tag": "noindex",
    },
  });
}
