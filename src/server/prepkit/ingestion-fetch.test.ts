/** @vitest-environment node */
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import {
  INGESTION_SOURCES,
  gitBlobSha,
  sha256Hex,
} from "@/lib/prepkit/ingestion";
import { acquireSource } from "./ingestion";
import {
  createGitHubFetcher,
  createRecordedFetcher,
  createRecordingFetcher,
  verifyBlob,
} from "./ingestion-fetch";

const source = INGESTION_SOURCES["tech-interview-handbook"];
const commit = source.pinnedCommit;
const temps: string[] = [];
afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  await Promise.all(
    temps.splice(0).map((dir) => rm(dir, { recursive: true, force: true })),
  );
});

function response(body: string, init: ResponseInit = {}) {
  return new Response(body, { status: 200, ...init });
}

describe("GitHub ingestion fetcher", () => {
  it("uses the mocked global fetch when no implementation is supplied", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(response("{}"));
    vi.stubGlobal("fetch", fetchMock);
    const fetcher = createGitHubFetcher({ timeoutMs: 50 });
    await expect(fetcher.tree(source, commit)).resolves.toEqual([]);
    expect(fetchMock).toHaveBeenCalledOnce();
    vi.unstubAllGlobals();
  });

  it("PK55 SSRF ingestion pins API requests, headers, token, redirect policy, tree and raw paths", async () => {
    const body = "fixture";
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(response(JSON.stringify({ sha: commit })))
      .mockResolvedValueOnce(
        response(
          JSON.stringify({
            tree: [
              {
                path: "a b.md",
                type: "blob",
                sha: gitBlobSha(new TextEncoder().encode(body)),
                size: body.length,
              },
            ],
          }),
        ),
      )
      .mockResolvedValueOnce(response(body));
    const fetcher = createGitHubFetcher({
      token: "synthetic-token",
      fetchImpl,
      timeoutMs: 50,
    });
    expect(await fetcher.headCommit(source)).toBe(commit);
    expect(await fetcher.tree(source, commit)).toHaveLength(1);
    expect(
      new TextDecoder().decode(
        await fetcher.file(source, commit, "a b.md", 20),
      ),
    ).toBe(body);
    expect(fetchImpl).toHaveBeenNthCalledWith(
      1,
      expect.stringContaining("/commits/main"),
      expect.objectContaining({
        redirect: "error",
        headers: expect.objectContaining({
          Authorization: "Bearer synthetic-token",
        }),
      }),
    );
    expect(fetchImpl).toHaveBeenNthCalledWith(
      3,
      expect.stringContaining("/a%20b.md"),
      expect.objectContaining({ redirect: "error" }),
    );
  });

  it("returns null for malformed HEAD JSON and rejects status, network, commit, path and tree failures", async () => {
    expect(
      await createGitHubFetcher({
        fetchImpl: vi.fn().mockResolvedValue(response('{"sha":"bad"}')),
      }).headCommit(source),
    ).toBeNull();
    await expect(
      createGitHubFetcher({
        fetchImpl: vi
          .fn()
          .mockResolvedValue(new Response("no", { status: 500 })),
      }).headCommit(source),
    ).rejects.toMatchObject({ code: "fetch-failed" });
    await expect(
      createGitHubFetcher({
        fetchImpl: vi
          .fn()
          .mockRejectedValue(new Error("https://private.invalid token")),
      }).headCommit(source),
    ).rejects.toMatchObject({
      code: "fetch-failed",
      message: expect.not.stringContaining("https://"),
    });
    const ok = createGitHubFetcher({
      fetchImpl: vi.fn().mockResolvedValue(response("{}")),
    });
    await expect(ok.tree(source, "bad")).rejects.toMatchObject({
      code: "fetch-failed",
    });
    await expect(
      ok.file(source, commit, "../secret", 10),
    ).rejects.toMatchObject({ code: "fetch-failed" });
    await expect(
      createGitHubFetcher({
        fetchImpl: vi.fn().mockResolvedValue(response('{"truncated":true}')),
      }).tree(source, commit),
    ).rejects.toMatchObject({ code: "limit-exceeded" });
    await expect(
      createGitHubFetcher({
        fetchImpl: vi
          .fn()
          .mockResolvedValue(
            response(
              JSON.stringify({ tree: [{ type: "blob" }, { type: "tree" }] }),
            ),
          ),
      }).tree(source, commit),
    ).resolves.toEqual([{ path: "", sha: "", size: 0 }]);
    const hugeTree = JSON.stringify({
      tree: Array.from({ length: 20_001 }, (_, i) => ({
        path: `${i}.md`,
        type: "blob",
        sha: "a",
        size: 1,
      })),
    });
    await expect(
      createGitHubFetcher({
        fetchImpl: vi.fn().mockResolvedValue(response(hugeTree)),
      }).tree(source, commit),
    ).rejects.toMatchObject({ code: "limit-exceeded" });
  });

  it("enforces declared and streamed file-size caps and handles empty bodies", async () => {
    const declared = createGitHubFetcher({
      fetchImpl: vi
        .fn()
        .mockResolvedValue(
          response("large", { headers: { "content-length": "20" } }),
        ),
    });
    await expect(
      declared.file(source, commit, "safe.md", 5),
    ).rejects.toMatchObject({ code: "limit-exceeded" });
    const streamed = createGitHubFetcher({
      fetchImpl: vi.fn().mockResolvedValue(response("sixsix")),
    });
    await expect(
      streamed.file(source, commit, "safe.md", 5),
    ).rejects.toMatchObject({ code: "limit-exceeded" });
    const empty = createGitHubFetcher({
      fetchImpl: vi.fn().mockResolvedValue(new Response(null, { status: 200 })),
    });
    expect(await empty.file(source, commit, "safe.md", 5)).toEqual(
      new Uint8Array(),
    );
  });
});

describe("recorded and recording fetchers", () => {
  it("replays checked-in recordings without network and verifies blobs", async () => {
    const fetcher = createRecordedFetcher(
      path.join(process.cwd(), "quality/ingestion-recordings"),
    );
    const tree = await fetcher.tree(source, commit);
    const target = tree.find((entry) => entry.path === source.licensePath);
    expect(target).toBeDefined();
    const bytes = await fetcher.file(
      source,
      commit,
      source.licensePath,
      65_536,
    );
    expect(() => verifyBlob(bytes, target?.sha ?? "")).not.toThrow();
    expect(await fetcher.headCommit(source)).toMatch(/^[a-f0-9]{40}$/);
    expect(() =>
      verifyBlob(new TextEncoder().encode("tampered"), target?.sha ?? ""),
    ).toThrowError(expect.objectContaining({ code: "hash-mismatch" }));
  });

  it("fails on absent/mismatched manifests, absent/oversize files, and traversal", async () => {
    const missing = createRecordedFetcher("/definitely/missing");
    await expect(missing.tree(source, commit)).rejects.toMatchObject({
      code: "fetch-failed",
    });
    const dir = await mkdtemp(path.join(os.tmpdir(), "prepkit-recording-"));
    temps.push(dir);
    const wrong = createRecordedFetcher(dir);
    await expect(
      wrong.file(source, commit, "../secret", 10),
    ).rejects.toMatchObject({ code: "fetch-failed" });
    const root = path.join(dir, source.id, commit);
    await mkdir(path.join(root, "files"), { recursive: true });
    await writeFile(
      path.join(root, "manifest.json"),
      JSON.stringify({ sourceId: "wrong", commit, headCommit: null, tree: [] }),
    );
    await expect(wrong.tree(source, commit)).rejects.toMatchObject({
      code: "fetch-failed",
    });
    await writeFile(
      path.join(root, "manifest.json"),
      JSON.stringify({
        sourceId: source.id,
        commit,
        headCommit: null,
        tree: [],
      }),
    );
    await expect(
      wrong.file(source, commit, "missing.md", 10),
    ).rejects.toMatchObject({ code: "fetch-failed" });
    await writeFile(path.join(root, "files/large.md"), "too large");
    await expect(
      wrong.file(source, commit, "large.md", 2),
    ).rejects.toMatchObject({ code: "limit-exceeded" });
  });

  it("records a filtered tree and fetched bytes in a deterministic manifest", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "prepkit-recorder-"));
    temps.push(dir);
    const bytes = new TextEncoder().encode("minimal fixture");
    const inner = {
      mode: "recorded" as const,
      headCommit: vi.fn().mockResolvedValue(commit),
      tree: vi.fn().mockResolvedValue([
        { path: "keep.md", sha: gitBlobSha(bytes), size: bytes.length },
        { path: "drop.md", sha: "0", size: 1 },
      ]),
      file: vi.fn().mockResolvedValue(bytes),
    };
    const recorder = createRecordingFetcher(
      inner,
      dir,
      (_definition, entries) => entries.filter((e) => e.path === "keep.md"),
    );
    expect(await recorder.headCommit(source)).toBe(commit);
    expect(await recorder.tree(source, commit)).toHaveLength(1);
    await recorder.file(source, commit, "keep.md", 100);
    await recorder.flush(source);
    const manifestPath = path.join(dir, source.id, commit, "manifest.json");
    expect(JSON.parse(await readFile(manifestPath, "utf8"))).toMatchObject({
      sourceId: source.id,
      commit,
      headCommit: commit,
      tree: [{ path: "keep.md" }],
    });
    const noReads = createRecordingFetcher(
      inner,
      dir,
      (_definition, entries) => entries,
    );
    await noReads.flush(source);

    const treeFirst = createRecordingFetcher(
      inner,
      dir,
      (_definition, entries) => entries,
    );
    await expect(treeFirst.tree(source, commit)).resolves.toHaveLength(2);
    await treeFirst.flush(source);
  });
});

describe("source acquisition caps and immutable evidence", () => {
  // A single-file source keeps these fixtures exact; prompt 60 gave the
  // handbook source many guide files.
  const source = INGESTION_SOURCES["reverse-interview"];
  const commit = source.pinnedCommit;
  const recordings = path.join(process.cwd(), "quality/ingestion-recordings");
  const base = createRecordedFetcher(recordings);

  it("acquires and verifies a complete recorded source", async () => {
    const acquired = await acquireSource(source, base);
    expect(acquired.commit).toBe(commit);
    expect(acquired.files.size).toBe(1);
    expect(acquired.snapshots).toHaveLength(2);
    expect(acquired.licenseSha256).toBe(source.licenseSha256);
  });

  it("fails for missing, changed, oversized and invalid-UTF8 source evidence", async () => {
    const tree = await base.tree(source, commit);
    const license = await base.file(source, commit, source.licensePath, 65_536);
    const contentPath = source.fetchPaths[0] as string;
    const content = await base.file(source, commit, contentPath, 1_048_576);
    const fetcher = (entries = tree, bytes = content) => ({
      mode: "recorded" as const,
      headCommit: vi.fn().mockResolvedValue(commit),
      tree: vi.fn().mockResolvedValue(entries),
      file: vi.fn(
        async (
          _definition: typeof source,
          _commit: string,
          filePath: string,
        ) => (filePath === source.licensePath ? license : bytes),
      ),
    });
    await expect(
      acquireSource(
        source,
        fetcher(tree.filter((e) => e.path !== source.licensePath)),
      ),
    ).rejects.toMatchObject({ code: "license-missing" });
    await expect(
      acquireSource({ ...source, licenseSha256: "0".repeat(64) }, fetcher()),
    ).rejects.toMatchObject({ code: "license-mismatch" });
    await expect(
      acquireSource({ ...source, maxFiles: 0 }, fetcher()),
    ).rejects.toMatchObject({ code: "limit-exceeded" });
    await expect(
      acquireSource(
        source,
        fetcher(tree.filter((e) => e.path !== contentPath)),
      ),
    ).rejects.toMatchObject({ code: "fetch-failed" });
    await expect(
      acquireSource(
        source,
        fetcher(
          tree.map((e) =>
            e.path === contentPath ? { ...e, size: 1_048_577 } : e,
          ),
        ),
      ),
    ).rejects.toMatchObject({ code: "limit-exceeded" });
    const invalid = new Uint8Array([0xc3, 0x28]);
    await expect(
      acquireSource(
        source,
        fetcher(
          tree.map((e) =>
            e.path === contentPath
              ? { ...e, sha: gitBlobSha(invalid), size: invalid.length }
              : e,
          ),
          invalid,
        ),
      ),
    ).rejects.toMatchObject({ code: "parse-failed" });
  });

  it("rechecks a changed HEAD license and caps metadata-only files", async () => {
    const tree = await base.tree(source, commit);
    const license = await base.file(source, commit, source.licensePath, 65_536);
    const contentPath = source.fetchPaths[0] as string;
    const content = await base.file(source, commit, contentPath, 1_048_576);
    const head = "f".repeat(40);
    const fetcher = (headLicense: Uint8Array) => ({
      mode: "recorded" as const,
      headCommit: vi.fn().mockResolvedValue(head),
      tree: vi.fn().mockResolvedValue(tree),
      file: vi.fn(
        async (
          _definition: typeof source,
          requestedCommit: string,
          filePath: string,
        ) =>
          requestedCommit === head && filePath === source.licensePath
            ? headLicense
            : filePath === source.licensePath
              ? license
              : content,
      ),
    });
    await expect(
      acquireSource(source, fetcher(new TextEncoder().encode("changed"))),
    ).rejects.toMatchObject({ code: "license-mismatch" });
    await expect(
      acquireSource(source, fetcher(license)),
    ).resolves.toMatchObject({ headCommit: head });

    const primer = INGESTION_SOURCES["system-design-primer"];
    const primerBase = createRecordedFetcher(recordings);
    const primerTree = await primerBase.tree(primer, primer.pinnedCommit);
    const spoofedTree = [
      ...primerTree,
      ...Array.from({ length: primer.maxFiles + 1 }, (_, index) => ({
        path: `resources/flash_cards/${index}.apkg`,
        sha: "a".repeat(40),
        size: 1,
      })),
    ];
    await expect(
      acquireSource(primer, {
        ...primerBase,
        tree: vi.fn().mockResolvedValue(spoofedTree),
      }),
    ).rejects.toMatchObject({ code: "limit-exceeded" });
    expect(sha256Hex(license)).toBe(source.licenseSha256);
  });
});
