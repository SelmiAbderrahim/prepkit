import { PREPKIT_PATH_HEADER } from "@/lib/prepkit/request-path";
import { siteConfig } from "@/lib/seo/site";

export const dynamic = "force-dynamic";

// A route response preserves an absolute Location. Next's middleware transport
// can relativize it against the internal server host before it reaches clients.
export function GET(request: Request) {
  const path = request.headers.get(PREPKIT_PATH_HEADER);
  const target = new URL(siteConfig.url);
  if (!path || !path.startsWith("/") || path.startsWith("//"))
    return new Response(null, { status: 404 });
  const requested = new URL(path, target);
  target.pathname = requested.pathname.replace(/\/+$/, "").toLowerCase() || "/";
  target.search = requested.search;
  return new Response(null, {
    status: 301,
    headers: { Location: target.href, "Cache-Control": "no-store" },
  });
}
