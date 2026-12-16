import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { writeJson } from "../../../scripts/prepkit-seed/json-file";

let root: string | undefined;
afterEach(async () => {
  if (root) await rm(root, { recursive: true, force: true });
  root = undefined;
});

it("leaves the prior export target intact when atomic replacement fails", async () => {
  root = await mkdtemp(join(tmpdir(), "prepkit-editorial-export-"));
  const output = join(root, "editorial.json");
  await mkdir(output);
  const sentinel = join(output, "prior-export.json");
  await writeFile(sentinel, '{"version":1}\n');

  await expect(
    writeJson(output, { version: 1, entries: [{ shouldNotPublish: true }] }),
  ).rejects.toThrow();
  expect(await readFile(sentinel, "utf8")).toBe('{"version":1}\n');
});
