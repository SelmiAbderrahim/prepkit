import { readinessResponse } from "@/server/prepkit/readiness";

/**
 * Readiness probe — `GET /api/readyz` (Docker healthcheck, load balancers).
 * Checks Postgres and Redis; see `readinessResponse`. Sub-paths are not probes.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ probe?: string[] }> };

export async function GET(_req: Request, { params }: Params) {
  if ((await params).probe?.length) {
    return new Response(null, { status: 404 });
  }
  return readinessResponse();
}
