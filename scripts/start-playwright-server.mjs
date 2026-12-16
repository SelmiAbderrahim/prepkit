import { cp, mkdir } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

const root = process.cwd();
const standalone = path.join(root, ".next", "standalone");

// Next's standalone server intentionally excludes static/public assets because
// a production deployment may serve them from a CDN. The browser smoke runs a
// self-contained local server, so mirror the two directories into the bundle.
await mkdir(path.join(standalone, ".next"), { recursive: true });
await cp(
  path.join(root, ".next", "static"),
  path.join(standalone, ".next", "static"),
  {
    recursive: true,
    force: true,
  },
);
await cp(path.join(root, "public"), path.join(standalone, "public"), {
  recursive: true,
  force: true,
});

process.env.HOSTNAME = "localhost";
process.env.PORT = process.argv[2] ?? "3100";
await import(pathToFileURL(path.join(standalone, "server.js")).href);
