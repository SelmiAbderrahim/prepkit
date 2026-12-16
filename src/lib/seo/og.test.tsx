/**
 * Unit tests for the shared OG frame.
 *
 * These pin the parts that are invisible in a PNG diff —
 * the RTL flip, the type scale, and the two failure paths that decide whether
 * a font problem degrades or 500s.
 */

import type { ReactElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  OG_CONTENT_TYPE,
  OG_SIZE,
  OgFrame,
  type OgFrameProps,
  ogAlt,
  ogFonts,
  ogText,
  ogTitleSize,
  renderOgImage,
} from "./og";
import { siteConfig } from "./site";

const CAIRO_CSS = `@font-face {
  font-family: 'Cairo';
  font-style: normal;
  font-weight: 400;
  src: url(https://fonts.gstatic.com/l/font?kit=400) format('truetype');
}
@font-face {
  font-family: 'Cairo';
  font-style: normal;
  font-weight: 700;
  src: url(https://fonts.gstatic.com/l/font?kit=700) format('truetype');
}`;

/** Walk a rendered element tree collecting every style object. */
function styles(node: unknown): Record<string, unknown>[] {
  if (Array.isArray(node)) return node.flatMap(styles);
  if (!node || typeof node !== "object") return [];
  const el = node as ReactElement<{
    style?: Record<string, unknown>;
    children?: unknown;
  }>;
  const own = el.props?.style ? [el.props.style] : [];
  const kids = el.props?.children;
  const children = Array.isArray(kids) ? kids : [kids];
  return [...own, ...children.flatMap(styles)];
}

/** Collect every text leaf in a rendered element tree. */
function texts(node: unknown): string[] {
  if (Array.isArray(node)) return node.flatMap(texts);
  if (typeof node === "string") return [node];
  if (typeof node === "number") return [String(node)];
  if (!node || typeof node !== "object") return [];
  const kids = (node as ReactElement<{ children?: unknown }>).props?.children;
  const children = Array.isArray(kids) ? kids : [kids];
  return children.flatMap(texts);
}

const base: OgFrameProps = {
  locale: "en",
  eyebrow: "Pricing",
  title: "Plans & credits",
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("ogAlt", () => {
  it("prefixes the brand and keeps the caller's translated title", () => {
    expect(ogAlt("メタタイトル")).toBe(`${siteConfig.name} — メタタイトル`);
  });
});

describe("ogTitleSize", () => {
  it("steps down for longer translations instead of clipping", () => {
    expect(ogTitleSize("Short title")).toBe(66);
    expect(ogTitleSize("x".repeat(41))).toBe(56);
    expect(ogTitleSize("x".repeat(59))).toBe(46);
  });
});

describe("ogText", () => {
  it("collects every rasterised string, including tiles and footnote", () => {
    const text = ogText({
      eyebrow: "Pricing",
      title: "Plans",
      subtitle: "Pay once",
      footnote: "USD only",
      tiles: [{ name: "3-pack", price: "$4.99" }],
    });
    // Drives the font subset request — a string missing here renders as tofu.
    for (const part of [
      siteConfig.name,
      "Pricing",
      "Plans",
      "Pay once",
      "USD only",
      "3-pack",
      "$4.99",
    ]) {
      expect(text).toContain(part);
    }
  });
});

describe("OgFrame", () => {
  it("aligns to the start edge in LTR", () => {
    const all = styles(OgFrame(base));
    expect(all[0]?.alignItems).toBe("flex-start");
    expect(all.some((s) => s.textAlign === "left")).toBe(true);
    expect(all.some((s) => s.flexDirection === "row-reverse")).toBe(false);
  });

  it("flips to the end edge in RTL", () => {
    // satori ignores `direction: rtl`, so Arabic correctness lives entirely in
    // these alignment/margin flips.
    const all = styles(
      OgFrame({
        ...base,
        locale: "ar",
        tiles: [{ name: "حزمة", price: "٤٫٩٩ US$" }],
      }),
    );
    expect(all[0]?.alignItems).toBe("flex-end");
    expect(all.some((s) => s.textAlign === "right")).toBe(true);
    expect(all.some((s) => s.flexDirection === "row-reverse")).toBe(true);
    // Tile spacing is mirrored too, or the chips crowd the wrong edge.
    expect(all.some((s) => s.marginLeft === 14 && s.marginRight === 0)).toBe(
      true,
    );
  });

  it("gives every container an explicit display:flex", () => {
    // A container without it is satori's most common hard failure.
    for (const style of styles(
      OgFrame({
        ...base,
        subtitle: "s",
        footnote: "f",
        tiles: [{ name: "n", price: "p" }],
      }),
    )) {
      expect(style.display).toBe("flex");
    }
  });

  it("omits the subtitle and tiles when the route supplies none", () => {
    const rendered = texts(OgFrame(base));
    expect(rendered).toContain("Plans & credits");
    expect(rendered).toContain("Pricing");
    expect(rendered).not.toContain("Pay once");
  });

  it("renders one tile per SKU", () => {
    const rendered = texts(
      OgFrame({
        ...base,
        tiles: [
          { name: "Single", price: "$2.99" },
          { name: "3-pack", price: "$4.99" },
        ],
        footnote: "All prices in USD.",
      }),
    );
    expect(rendered).toContain("Single");
    expect(rendered).toContain("$2.99");
    expect(rendered).toContain("3-pack");
    expect(rendered).toContain("$4.99");
    expect(rendered).toContain("All prices in USD.");
  });
});

describe("ogFonts", () => {
  it("uses the automatic fallback for every non-Arabic locale", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    for (const locale of ["en", "de", "ja", "ru", "zh"] as const) {
      expect(await ogFonts(locale, "text")).toBeUndefined();
    }
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("loads both Cairo weights, subset to the card's own text", async () => {
    const seen: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        seen.push(url);
        return url.includes("css2")
          ? { text: async () => CAIRO_CSS }
          : { arrayBuffer: async () => new ArrayBuffer(8) };
      }),
    );

    const fonts = await ogFonts("ar", "لا يوجد");
    expect(fonts).toHaveLength(2);
    expect(fonts?.map((f) => f.weight)).toEqual([400, 700]);
    expect(fonts?.every((f) => f.name === "Cairo")).toBe(true);
    expect(seen[0]).toContain("family=Cairo");
    expect(seen[0]).toContain(`text=${encodeURIComponent("لا يوجد")}`);
  });

  it("memoises per text so one build does not refetch the same subset", async () => {
    const fetchMock = vi.fn(async (url: string) =>
      url.includes("css2")
        ? { text: async () => CAIRO_CSS }
        : { arrayBuffer: async () => new ArrayBuffer(8) },
    );
    vi.stubGlobal("fetch", fetchMock);
    await ogFonts("ar", "memoised sample");
    const afterFirst = fetchMock.mock.calls.length;
    await ogFonts("ar", "memoised sample");
    expect(fetchMock.mock.calls.length).toBe(afterFirst);
  });

  it("falls back to the automatic font when Google Fonts is unreachable", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("offline");
      }),
    );
    expect(await ogFonts("ar", "offline build")).toBeUndefined();
  });

  it("falls back when the CSS carries no usable src", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ text: async () => "/* nothing */" })),
    );
    expect(await ogFonts("ar", "empty css")).toBeUndefined();
  });
});

describe("renderOgImage", () => {
  it("returns a cacheable PNG response", async () => {
    const res = await renderOgImage("en", {
      eyebrow: "Pricing",
      title: "Plans & credits",
      subtitle: "Pay once or subscribe.",
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe(OG_CONTENT_TYPE);
    expect(res.headers.get("cache-control")).toContain("immutable");
    const bytes = new Uint8Array(await res.arrayBuffer());
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    expect(view.getUint32(16)).toBe(OG_SIZE.width);
    expect(view.getUint32(20)).toBe(OG_SIZE.height);
  });

  it("degrades to the brand card instead of 500ing when the font is unusable", async () => {
    // The real-world trigger is a font whose ligature lookups crash the
    // bundled shaper (`lookupType: 5 - substFormat: 3`); an unparseable font
    // body reproduces the same "rasterisation throws" path deterministically.
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) =>
        url.includes("css2")
          ? { text: async () => CAIRO_CSS }
          : { arrayBuffer: async () => new ArrayBuffer(8) },
      ),
    );
    const res = await renderOgImage("ar", {
      eyebrow: "متطلبات الولاية",
      title: "لا يوجد إلزام على مستوى الولاية",
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe(OG_CONTENT_TYPE);
    const bytes = new Uint8Array(await res.arrayBuffer());
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    expect(view.getUint32(16)).toBe(OG_SIZE.width);
    expect(view.getUint32(20)).toBe(OG_SIZE.height);
  });
});
