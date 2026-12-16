import manifest from "../../../public/brand/manifest.json";

/**
 * Build-time view of the asset contract (`public/brand/manifest.json`).
 *
 * Only entries with `status: "ready"` and at least one served file may be
 * used by a page. A family without files (hero, for example) has no entry, so the
 * landing page composes its slot in vector form; nothing here invents a path
 * for a missing asset.
 */
export type BrandTheme = "light" | "dark";
export type BrandDirection = "ltr" | "rtl" | "neutral";

export type BrandFile = {
  /** Public URL path (the manifest stores `public/...`). */
  src: string;
  width: number;
  height: number;
  format: string;
  theme: BrandTheme;
  direction: BrandDirection;
  /** Flat placeholder color recorded by the optimizer, when present. */
  dominantColor?: string;
};

type ManifestFile = {
  path: string;
  width: number;
  height: number;
  format: string;
  theme: string;
  direction: string;
  dominantColor?: string;
};

type ManifestAsset = {
  id: string;
  status: string;
  altKey?: string;
  files?: ManifestFile[];
};

const assets = (manifest as { assets: ManifestAsset[] }).assets;

function toPublicPath(path: string): string {
  return path.startsWith("public/") ? `/${path.slice("public/".length)}` : path;
}

/** Served files of a ready asset family, or an empty list when deferred. */
export function brandAssetFiles(id: string): BrandFile[] {
  const asset = assets.find((entry) => entry.id === id);
  if (!asset || asset.status !== "ready" || !asset.files?.length) return [];
  return asset.files.map((file) => ({
    src: toPublicPath(file.path),
    width: file.width,
    height: file.height,
    format: file.format,
    theme: file.theme === "dark" ? "dark" : "light",
    direction:
      file.direction === "rtl"
        ? "rtl"
        : file.direction === "ltr"
          ? "ltr"
          : "neutral",
    ...(file.dominantColor ? { dominantColor: file.dominantColor } : {}),
  }));
}

/**
 * A one-color SVG placeholder for `next/image`'s blur slot, built from the
 * manifest's recorded dominant color so the reserved box matches the art
 * before it decodes. Falls back to the canvas token when none is recorded.
 */
export function placeholderDataUrl(file: Pick<BrandFile, "dominantColor">) {
  const color = file.dominantColor ?? "hsl(210,20%,98%)";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8" fill="${color}"/></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/** True when the family may be rendered from the manifest. */
export function brandAssetReady(id: string): boolean {
  return brandAssetFiles(id).length > 0;
}

export type HeroArtSet = {
  /** Largest desktop variant per format, for `<source>` and `<img>`. */
  desktop: { avif?: BrandFile; webp?: BrandFile };
  mobile: { avif?: BrandFile; webp?: BrandFile };
};

/**
 * The hero variants for one theme and direction. Direction-neutral files
 * satisfy both directions. Returns null while the family is deferred.
 */
export function heroArtFor(
  theme: BrandTheme,
  direction: "ltr" | "rtl",
): HeroArtSet | null {
  const files = brandAssetFiles("hero").filter(
    (file) =>
      file.theme === theme &&
      (file.direction === direction || file.direction === "neutral"),
  );
  if (files.length === 0) return null;
  const pick = (
    predicate: (file: BrandFile) => boolean,
    format: string,
  ): BrandFile | undefined =>
    files
      .filter((file) => predicate(file) && file.format === format)
      .sort((a, b) => b.width - a.width)[0];
  const isMobile = (file: BrandFile) => file.height > file.width;
  const set: HeroArtSet = {
    desktop: {
      avif: pick((file) => !isMobile(file), "avif"),
      webp: pick((file) => !isMobile(file), "webp"),
    },
    mobile: {
      avif: pick(isMobile, "avif"),
      webp: pick(isMobile, "webp"),
    },
  };
  return set.desktop.avif || set.desktop.webp ? set : null;
}

/** Public path of the identity mark for a theme (always ready). */
export function brandMarkSrc(theme: BrandTheme): string | null {
  return (
    brandAssetFiles(`mark-${theme}`)[0]?.src ??
    brandAssetFiles("mark-light")[0]?.src ??
    null
  );
}

/** Organization logo for structured data: the 512 px app icon. */
export function brandLogoSrc(): string | null {
  return brandAssetFiles("app-512")[0]?.src ?? null;
}
