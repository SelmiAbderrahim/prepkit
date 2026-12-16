/** @vitest-environment node */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { readAcquisition } from "../../../scripts/prepkit-seed/listing-acquisition";

const load = (name: string) =>
  JSON.parse(readFileSync(`data/prepkit-seed/${name}.json`, "utf8"));

// These cases read and hash the full reviewed catalog artifacts; on a
// loaded host one case can pass 5 s, so the file gets a wider timeout.
describe("reviewed listing acquisition", { timeout: 30_000 }, () => {
  it("replays every approved row without borrowing collection publishers or prices", async () => {
    const file = load("listing-acquisition");
    const records = await readAcquisition(load("listing-editorial"), file);
    expect(records).toHaveLength(
      file.entries.filter(
        (e: { review: { status: string } }) => e.review.status === "approved",
      ).length,
    );
    expect(records.length).toBeGreaterThan(0);
    for (const record of records)
      expect(record.data).toMatchObject({
        publisher: null,
        priceModel: "unknown",
        priceMinor: null,
        currency: null,
        difficulty: "unknown",
      });
    const linked = records.find((r) => r.data.sourceRepo === "awesome-python");
    expect(linked?.data.attribution.sourceUrl).toContain(
      "/vinta/awesome-python/blob/",
    );
    expect(linked?.data.attribution.modificationNote).toContain(
      "selection only",
    );
  });

  it("rejects an approval detached from its exact reviewed hash", async () => {
    const file = load("listing-acquisition");
    file.entries[0].review.reviewedHash = "0".repeat(64);
    await expect(
      readAcquisition(load("listing-editorial"), file),
    ).rejects.toThrow("publication-exact-review-required");
  });

  it("rejects locale prose changes after review", async () => {
    const editorial = load("listing-editorial");
    const row = editorial.entries.find((e: { sourceKey: string }) =>
      e.sourceKey.startsWith("discovery:"),
    );
    row.editorial.locales.fr.summary += " Additional unreviewed claim.";
    await expect(
      readAcquisition(editorial, load("listing-acquisition")),
    ).rejects.toThrow("publication-review-content-changed");
  });

  it("rejects changed provenance, missing editorial and a repeated row", async () => {
    const moved = load("listing-acquisition");
    moved.entries[0].candidate.url = "https://example.com/elsewhere";
    await expect(
      readAcquisition(load("listing-editorial"), moved),
    ).rejects.toThrow("publication-review-content-changed");

    const editorial = load("listing-editorial");
    editorial.entries = editorial.entries.filter(
      (e: { sourceKey: string }) => !e.sourceKey.startsWith("discovery:"),
    );
    await expect(
      readAcquisition(editorial, load("listing-acquisition")),
    ).rejects.toThrow("publication-review-content-changed");

    const repeated = load("listing-acquisition");
    repeated.entries.push(repeated.entries[0]);
    await expect(
      readAcquisition(load("listing-editorial"), repeated),
    ).rejects.toThrow("publication-duplicate-review");
  });

  it("rejects a missing source, a changed licence text and a different repository", async () => {
    const id = load("listing-acquisition").entries[0].sourceId;
    for (const change of [
      (sources: Record<string, unknown>) => Reflect.deleteProperty(sources, id),
      (sources: Record<string, { licenseText: string }>) => {
        sources[id]!.licenseText += " Extra permission.";
      },
      (sources: Record<string, { repo: string }>) => {
        sources[id]!.repo = "different";
      },
      (sources: Record<string, { commit: string }>) => {
        sources[id]!.commit = "0".repeat(40);
      },
    ]) {
      const file = load("listing-acquisition");
      change(file.sources);
      await expect(
        readAcquisition(load("listing-editorial"), file),
      ).rejects.toThrow("publication-license-not-cleared");
    }
  });

  it("rejects a NOTICE whose text no longer matches its recorded hash", async () => {
    const file = load("listing-acquisition");
    file.sources["school-of-sre"].notice.text += "\nAnother line.\n";
    await expect(
      readAcquisition(load("listing-editorial"), file),
    ).rejects.toThrow("publication-license-notice-required");
  });

  it("refuses a publication where one source exceeds two fifths", async () => {
    const file = load("listing-acquisition");
    file.entries = file.entries.filter(
      (e: { sourceId: string }) => e.sourceId === "engineering-playbook",
    );
    await expect(
      readAcquisition(load("listing-editorial"), file),
    ).rejects.toThrow("publication-source-concentration");
  });

  it("reads an empty file as no additions", async () => {
    await expect(
      readAcquisition(load("listing-editorial"), {
        version: 2,
        sources: {},
        entries: [],
      }),
    ).resolves.toEqual([]);
  });
});
