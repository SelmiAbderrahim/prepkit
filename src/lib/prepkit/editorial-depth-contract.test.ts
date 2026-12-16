import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import {
  editorialFile,
  verifyEditorialEvidence,
} from "../../../scripts/prepkit-seed/editorial";

// Reads and hashes the full reviewed catalog editorial; on a loaded host the
// case can pass 5 s, so the file gets a wider timeout.
describe("listing editorial evidence", { timeout: 30_000 }, () => {
  it("binds factual claims to the recorded evidence", async () => {
    const editorial = editorialFile.parse(
      JSON.parse(
        await readFile("data/prepkit-seed/listing-editorial.json", "utf8"),
      ),
    );
    await expect(
      verifyEditorialEvidence(
        editorial,
        "data/prepkit-seed/repository-recordings",
      ),
    ).resolves.toEqual(editorial);
    for (const entry of editorial.entries) {
      expect(entry.editorial.sourceContentHash).toBe(entry.contentHash);
      for (const evidence of entry.editorial.evidence) {
        expect(evidence.path).not.toMatch(/^\/|\.\./);
        expect(evidence.claim.trim()).not.toBe("");
        expect(evidence.locator.trim()).not.toBe("");
        expect(evidence.sha256).toMatch(/^[a-f0-9]{64}$/);
      }
    }
  });
});
