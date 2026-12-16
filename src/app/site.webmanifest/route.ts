import { prepkitWebManifest } from "@/lib/prepkit/web-manifest";

export function GET() {
  return Response.json(prepkitWebManifest("en"), {
    headers: { "Cache-Control": "public, max-age=3600" },
  });
}
