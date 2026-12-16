// @vitest-environment node
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const locales = ["en", "es", "fr", "de", "ar", "ru", "zh", "ja"];
const banned = [
  /\bunlock/i,
  /supercharge/i,
  /\belevate/i,
  /seamless/i,
  /revolutioni[sz]e/i,
  /game-changer/i,
  /\b10x\b/i,
  /testimonial/i,
  /trusted by/i,
  /\bjoin \d/i,
  /\d[\d,]*\+? (users|members|candidates|engineers) /i,
  /guarantee/i,
  /[\u{1f300}-\u{1faff}]/u,
];

function flatten(value: unknown, path = ""): [string, string][] {
  if (!value || typeof value !== "object") return [[path, String(value ?? "")]];
  return Object.entries(value).flatMap(([key, child]) =>
    flatten(child, path ? `${path}.${key}` : key),
  );
}

function files(root: string): string[] {
  return readdirSync(root).flatMap((name) => {
    const path = join(root, name);
    return statSync(path).isDirectory() ? files(path) : [path];
  });
}

describe("landing AI-slop and generated-asset guard", () => {
  it.each(locales)(
    "keeps every %s landing catalog value specific and honest",
    (locale) => {
      const catalog = JSON.parse(
        readFileSync(`messages/${locale}.json`, "utf8"),
      );
      const values = flatten(catalog.prepkit?.landing, "prepkit.landing");
      expect(values.length).toBeGreaterThan(50);
      const violations = values.flatMap(([key, text]) =>
        banned
          .filter((pattern) => pattern.test(text))
          .map((pattern) => `${key}: ${pattern}`),
      );
      expect(violations).toEqual([]);
      expect(values.filter(([, text]) => text.trim() === "")).toEqual([]);
    },
  );

  it("has a manifest record for every raster file in the owned brand directory", () => {
    const manifest = JSON.parse(
      readFileSync("public/brand/manifest.json", "utf8"),
    );
    const declared = new Set(
      manifest.assets.flatMap((asset: { files?: { path: string }[] }) =>
        (asset.files ?? []).map((file) => file.path),
      ),
    );
    const raster = files("public/brand/prepkit")
      .filter((path) => /\.(?:avif|webp|png|jpe?g)$/i.test(path))
      .map((path) => relative(process.cwd(), path));
    expect(raster.length).toBeGreaterThan(0);
    expect(raster.filter((path) => !declared.has(path))).toEqual([]);
  });

  it("contains no testimonial component or hard-coded audience count in landing source", () => {
    const source = files("src/components/prepkit/landing")
      .filter((path) => path.endsWith(".tsx") && !path.includes(".test."))
      .map((path) => readFileSync(path, "utf8"))
      .join("\n");
    expect(source).not.toMatch(/testimonial|trusted by/i);
    expect(source).not.toMatch(
      /\b\d[\d,]*\+?\s+(users|members|candidates|engineers)\b/i,
    );
  });
});
