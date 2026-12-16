// @vitest-environment node
//
// Prompt 64 P0-1: `scripts/link-check.mjs` against a tiny local fixture
// site. The negative fixture proves the checker fails on a broken internal
// link; the positive one proves permanent redirects to a 200 and signed-out
// member links that redirect to sign-in pass and are listed.
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { type Server, createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

type Routes = Record<
  string,
  { status: number; body?: string; location?: string; type?: string }
>;

let server: Server | null = null;

async function serve(routes: (origin: string) => Routes) {
  let origin = "";
  server = createServer((request, response) => {
    const route = routes(origin)[request.url ?? "/"];
    if (!route) {
      response.writeHead(404, { "Content-Type": "text/html" });
      response.end("<h1>Not found</h1>");
      return;
    }
    response.writeHead(route.status, {
      "Content-Type": route.type ?? "text/html",
      ...(route.location ? { Location: route.location } : {}),
    });
    response.end(route.body ?? "");
  });
  await new Promise<void>((resolve) =>
    server?.listen(0, "127.0.0.1", () => resolve()),
  );
  origin = `http://127.0.0.1:${(server?.address() as AddressInfo).port}`;
  return origin;
}

afterEach(async () => {
  await new Promise<void>((resolve) => {
    if (!server) return resolve();
    server.close(() => resolve());
  });
  server = null;
});

function run(origin: string) {
  const out = join(mkdtempSync(join(tmpdir(), "link-check-")), "report.json");
  return new Promise<{ code: number | null; report: Record<string, unknown> }>(
    (resolve) => {
      const child = spawn(
        process.execPath,
        ["scripts/link-check.mjs", origin, `--out=${out}`, "--locales=en"],
        { stdio: "ignore" },
      );
      child.on("exit", (code) =>
        resolve({ code, report: JSON.parse(readFileSync(out, "utf8")) }),
      );
    },
  );
}

const sitemap = (origin: string, paths: string[]) => ({
  "/robots.txt": {
    status: 200,
    type: "text/plain",
    body: `User-agent: *\nSitemap: ${origin}/sitemap.xml\n`,
  },
  "/sitemap.xml": {
    status: 200,
    type: "application/xml",
    body: `<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${paths
      .map((path) => `<url><loc>${origin}${path}</loc></url>`)
      .join("")}</urlset>`,
  },
});

describe("internal link checker", () => {
  it("fails on a broken internal link and names the page linking to it", async () => {
    const origin = await serve((base) => ({
      ...sitemap(base, ["/en"]),
      "/en": {
        status: 200,
        body: '<a href="/en/questions/invert-binary-tree">Question details</a><a href="https://example.com/x">external</a>',
      },
      "/en/questions/invert-binary-tree": { status: 503 },
    }));
    const { code, report } = await run(origin);
    expect(code).toBe(1);
    expect(report.failures).toEqual([
      {
        url: `${origin}/en/questions/invert-binary-tree`,
        problem: "HTTP 503",
        referrers: [`${origin}/en`],
      },
    ]);
  }, 30000);

  it("passes permanent redirects to a 200 and lists them", async () => {
    const origin = await serve((base) => ({
      ...sitemap(base, ["/en", "/en/about"]),
      "/en": {
        status: 200,
        body: '<a href="/en/legal/about">About</a><a href="/en/member/interviews?track=behavioral">Practice</a><a href="/en/about">About</a>',
      },
      "/en/about": { status: 200, body: "<h1>About</h1>" },
      "/en/legal/about": { status: 308, location: `${base}/en/about` },
      "/en/member/interviews?track=behavioral": {
        status: 307,
        location: `${base}/en/sign-in?next=%2Fen%2Fmember%2Finterviews`,
      },
      "/en/sign-in?next=%2Fen%2Fmember%2Finterviews": {
        status: 200,
        body: "<h1>Sign in</h1>",
      },
    }));
    const { code, report } = await run(origin);
    expect(report.failures).toEqual([]);
    expect(code).toBe(0);
    expect(report.permanentRedirects).toEqual([
      {
        url: `${origin}/en/legal/about`,
        to: `${origin}/en/about`,
        statuses: [308],
      },
    ]);
  }, 30000);

  it("fails a temporary redirect on a public page", async () => {
    const origin = await serve((base) => ({
      ...sitemap(base, ["/en"]),
      "/en": { status: 200, body: '<a href="/en/old">Old</a>' },
      "/en/old": { status: 302, location: `${base}/en` },
    }));
    const { code, report } = await run(origin);
    expect(code).toBe(1);
    expect(report.failures).toEqual([
      expect.objectContaining({
        url: `${origin}/en/old`,
        problem: "Temporary redirect 302 to a 200",
      }),
    ]);
  }, 30000);
});
