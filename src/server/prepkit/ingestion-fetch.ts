import "server-only";

import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import {
  type AcquisitionSourceDefinition,
  INGESTION_LIMITS,
  IngestionError,
  gitBlobSha,
  sanitizeErrorSummary,
} from "@/lib/prepkit/ingestion";

/**
 * Read-only acquisition of pinned repository content. Content is read through
 * the GitHub REST tree API and immutable `raw.githubusercontent.com` URLs at a
 * full commit SHA. Nothing is cloned into a working tree, installed, or
 * executed, and rendered project websites are never requested.
 */

export type TreeEntry = { path: string; sha: string; size: number };

export interface SourceFetcher {
  readonly mode: "github-api" | "git" | "recorded";
  /** Current default-branch HEAD, used only to detect upstream license drift. */
  headCommit(definition: AcquisitionSourceDefinition): Promise<string | null>;
  tree(
    definition: AcquisitionSourceDefinition,
    commit: string,
  ): Promise<TreeEntry[]>;
  file(
    definition: AcquisitionSourceDefinition,
    commit: string,
    filePath: string,
    maxBytes: number,
  ): Promise<Uint8Array>;
}

const COMMIT = /^[a-f0-9]{40}$/;
const SAFE_PATH =
  /^(?!\/)(?!.*(?:^|\/)\.\.(?:\/|$))[A-Za-z0-9 ._\-/+()&,'[\]]{1,512}$/;

function assertCommit(commit: string) {
  if (!COMMIT.test(commit))
    throw new IngestionError("fetch-failed", "Invalid commit");
}

function assertPath(filePath: string) {
  if (!SAFE_PATH.test(filePath))
    throw new IngestionError("fetch-failed", "Unsafe path");
}

async function readCapped(
  response: Response,
  maxBytes: number,
): Promise<Uint8Array> {
  const declared = Number(response.headers.get("content-length") ?? "0");
  if (declared > maxBytes) {
    throw new IngestionError("limit-exceeded", "File exceeds the size cap");
  }
  if (!response.body) return new Uint8Array();
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw new IngestionError("limit-exceeded", "File exceeds the size cap");
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

export function createGitHubFetcher(options: {
  token?: string | null;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}): SourceFetcher {
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? 30_000;
  const apiHeaders: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "prepkit-ingestion",
  };
  if (options.token) apiHeaders.Authorization = `Bearer ${options.token}`;

  async function request(url: string, headers: Record<string, string>) {
    let response: Response;
    try {
      response = await fetchImpl(url, {
        headers,
        redirect: "error",
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      throw new IngestionError(
        "fetch-failed",
        sanitizeErrorSummary(`Request failed: ${(error as Error).message}`),
      );
    }
    if (!response.ok) {
      throw new IngestionError(
        "fetch-failed",
        `GitHub responded ${response.status}`,
      );
    }
    return response;
  }

  return {
    mode: "github-api",
    async headCommit(definition) {
      const url = `https://api.github.com/repos/${definition.owner}/${definition.repo}/commits/${encodeURIComponent(definition.branch)}`;
      const response = await request(url, apiHeaders);
      const body = (await readCapped(response, 2_000_000)) as Uint8Array;
      const sha = (
        JSON.parse(new TextDecoder().decode(body)) as { sha?: unknown }
      ).sha;
      return typeof sha === "string" && COMMIT.test(sha) ? sha : null;
    },
    async tree(definition, commit) {
      assertCommit(commit);
      const url = `https://api.github.com/repos/${definition.owner}/${definition.repo}/git/trees/${commit}?recursive=1`;
      const response = await request(url, apiHeaders);
      const body = await readCapped(response, 16_000_000);
      const parsed = JSON.parse(new TextDecoder().decode(body)) as {
        truncated?: boolean;
        tree?: Array<{
          path?: unknown;
          type?: unknown;
          sha?: unknown;
          size?: unknown;
        }>;
      };
      if (parsed.truncated) {
        throw new IngestionError(
          "limit-exceeded",
          "Repository tree is truncated",
        );
      }
      const entries = (parsed.tree ?? [])
        .filter((e) => e.type === "blob")
        .map((e) => ({
          path: String(e.path ?? ""),
          sha: String(e.sha ?? ""),
          size: Number(e.size ?? 0),
        }));
      if (entries.length > INGESTION_LIMITS.maxTreeEntries) {
        throw new IngestionError(
          "limit-exceeded",
          "Repository tree is too large",
        );
      }
      return entries;
    },
    async file(definition, commit, filePath, maxBytes) {
      assertCommit(commit);
      assertPath(filePath);
      const encoded = filePath.split("/").map(encodeURIComponent).join("/");
      const url = `https://raw.githubusercontent.com/${definition.owner}/${definition.repo}/${commit}/${encoded}`;
      const response = await request(url, {
        "User-Agent": "prepkit-ingestion",
      });
      return readCapped(response, maxBytes);
    },
  };
}

/**
 * Replays a recording made by `createRecordingFetcher`. The deterministic
 * dry run and CI use this mode so the gate never touches the live network.
 * Layout: `<root>/<sourceId>/<commit>/manifest.json` plus `files/<path>`.
 */
type RecordingManifest = {
  acquisitionMethod?: "github-api" | "git" | "recorded";
  sourceId: string;
  commit: string;
  headCommit: string | null;
  tree: TreeEntry[];
};

async function readManifest(
  root: string,
  definition: AcquisitionSourceDefinition,
  commit: string,
) {
  assertCommit(commit);
  const file = path.join(root, definition.id, commit, "manifest.json");
  let raw: string;
  try {
    raw = await readFile(file, "utf8");
  } catch {
    throw new IngestionError(
      "fetch-failed",
      "Recording is missing for this source commit",
    );
  }
  const manifest = JSON.parse(raw) as RecordingManifest;
  if (manifest.sourceId !== definition.id || manifest.commit !== commit) {
    throw new IngestionError(
      "fetch-failed",
      "Recording manifest does not match",
    );
  }
  return manifest;
}

function recordedPath(
  root: string,
  definition: AcquisitionSourceDefinition,
  commit: string,
  filePath: string,
) {
  assertPath(filePath);
  const base = path.resolve(root, definition.id, commit, "files");
  return path.resolve(base, filePath);
}

export function createRecordedFetcher(root: string): SourceFetcher {
  return {
    mode: "recorded",
    async headCommit(definition) {
      const manifest = await readManifest(
        root,
        definition,
        definition.pinnedCommit,
      );
      return manifest.headCommit;
    },
    async tree(definition, commit) {
      return (await readManifest(root, definition, commit)).tree;
    },
    async file(definition, commit, filePath, maxBytes) {
      let bytes: Uint8Array;
      try {
        bytes = new Uint8Array(
          await readFile(recordedPath(root, definition, commit, filePath)),
        );
      } catch (error) {
        if (error instanceof IngestionError) throw error;
        throw new IngestionError("fetch-failed", "Recorded file is missing");
      }
      if (bytes.byteLength > maxBytes) {
        throw new IngestionError("limit-exceeded", "File exceeds the size cap");
      }
      return bytes;
    },
  };
}

/**
 * Wraps a live fetcher and writes what it reads into a recording directory.
 * `treeFilter` narrows large trees to a reviewed subset so recordings stay
 * small; recorded files are byte-identical to the pinned commit.
 */
export function createRecordingFetcher(
  inner: SourceFetcher,
  root: string,
  treeFilter: (
    definition: AcquisitionSourceDefinition,
    entries: TreeEntry[],
  ) => TreeEntry[],
): SourceFetcher & {
  flush(definition: AcquisitionSourceDefinition): Promise<void>;
} {
  const manifests = new Map<string, RecordingManifest>();
  return {
    mode: inner.mode,
    async headCommit(definition) {
      const head = await inner.headCommit(definition);
      const manifest = manifests.get(definition.id) ?? {
        sourceId: definition.id,
        acquisitionMethod: inner.mode,
        commit: definition.pinnedCommit,
        headCommit: null,
        tree: [],
      };
      manifest.headCommit = head;
      manifests.set(definition.id, manifest);
      return head;
    },
    async tree(definition, commit) {
      const entries = treeFilter(
        definition,
        await inner.tree(definition, commit),
      );
      const manifest = manifests.get(definition.id) ?? {
        sourceId: definition.id,
        acquisitionMethod: inner.mode,
        commit,
        headCommit: null,
        tree: [],
      };
      manifest.tree = entries;
      manifests.set(definition.id, manifest);
      return entries;
    },
    async file(definition, commit, filePath, maxBytes) {
      const bytes = await inner.file(definition, commit, filePath, maxBytes);
      const target = recordedPath(root, definition, commit, filePath);
      await mkdir(path.dirname(target), { recursive: true });
      await writeFile(target, bytes);
      return bytes;
    },
    async flush(definition) {
      const manifest = manifests.get(definition.id);
      if (!manifest) return;
      const dir = path.join(root, definition.id, manifest.commit);
      await mkdir(dir, { recursive: true });
      await writeFile(
        path.join(dir, "manifest.json"),
        `${JSON.stringify(manifest, null, 2)}\n`,
      );
    },
  };
}

/** Verifies fetched bytes against the blob SHA in the pinned commit tree. */
export function verifyBlob(bytes: Uint8Array, expectedSha: string) {
  if (gitBlobSha(bytes) !== expectedSha) {
    throw new IngestionError(
      "hash-mismatch",
      "Fetched content does not match the commit tree",
    );
  }
}
