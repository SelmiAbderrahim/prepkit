import { badgeResponse } from "@/server/prepkit/badge-image";

/**
 * Embeddable badge image (prompt 41). Served with long public cache headers
 * and `Cross-Origin-Resource-Policy: cross-origin` so publisher pages can
 * load it; see `src/server/prepkit/badge-image.ts`.
 */

export const runtime = "nodejs";

export function GET(req: Request): Response {
  return badgeResponse(req);
}
