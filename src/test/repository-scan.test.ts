// @vitest-environment node
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";

import { describe, expect, it } from "vitest";

const TEXT =
  /\.(?:ts|tsx|js|mjs|cjs|json|md|yml|yaml|toml|txt|sql|html|css|svg|sh|conf|example)$|(?:^|\/)(?:Makefile|Dockerfile|LICENSE|\.env\.example|\.gitleaksignore|\.gitignore|\.dockerignore|\.gitattributes)$/;
const self = "src/test/repository-scan.test.ts";

/** Every file that a commit would publish. */
const files = execFileSync("git", ["ls-files", "-co", "--exclude-standard"], {
  encoding: "utf8",
  maxBuffer: 32 * 1024 * 1024,
})
  .split("\n")
  .filter(
    (file) =>
      file &&
      file !== self &&
      TEXT.test(file) &&
      existsSync(file) &&
      statSync(file).isFile(),
  );

describe("repository scan", { timeout: 60_000 }, () => {
  it("names no retired product outside the kept database history", () => {
    const allowed = (file: string) =>
      file.startsWith("drizzle/") ||
      file === "src/server/db/schema.ts" ||
      file === "docker/compose/docker-compose.prod.yml";
    expect(files.length).toBeGreaterThan(1000);
    expect(
      files.filter(
        (file) =>
          !allowed(file) &&
          /quickstub|paystub|pssmngr/i.test(readFileSync(file, "utf8")),
      ),
    ).toEqual([]);
  });

  it("has no hard-coded production host in runtime code", () => {
    const runtime = files.filter(
      (file) =>
        /^(?:src|scripts)\/|^next\.config\./.test(file) &&
        !/\.(?:test|spec|e2e)\.[cm]?[jt]sx?$|^src\/test\/|\.snap$/.test(file),
    );
    expect(runtime.length).toBeGreaterThan(500);
    expect(
      runtime.filter((file) => {
        // The documented default mailbox is a postal address, not the site's
        // origin, which must come from NEXT_PUBLIC_APP_URL.
        const source = readFileSync(file, "utf8").replaceAll(
          "support@prepkit.dev",
          "",
        );
        return /prepkit\.dev/i.test(source);
      }),
    ).toEqual([]);
  });
});
