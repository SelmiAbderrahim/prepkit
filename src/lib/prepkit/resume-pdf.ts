"use client";

/**
 * Read the text of a resume PDF in the browser (prompt 67, J.4). The file
 * never leaves this tab: pdf.js loads only when a PDF is chosen and runs its
 * worker from this site's own origin. A scanned PDF has no text layer; the
 * caller then asks the member to paste the text instead.
 */
export const RESUME_PDF_MAX_BYTES = 5 * 1024 * 1024;
export const RESUME_PDF_MAX_PAGES = 10;

export type PdfResult =
  | { ok: true; text: string; truncated: boolean }
  | { ok: false; reason: "too_large" | "not_pdf" | "no_text" | "unreadable" };

export async function extractPdfText(file: File): Promise<PdfResult> {
  if (file.size > RESUME_PDF_MAX_BYTES)
    return { ok: false, reason: "too_large" };
  if (file.type && file.type !== "application/pdf")
    return { ok: false, reason: "not_pdf" };
  try {
    const pdfjs = await import("pdfjs-dist");
    pdfjs.GlobalWorkerOptions.workerSrc = new URL(
      "pdfjs-dist/build/pdf.worker.min.mjs",
      import.meta.url,
    ).toString();
    // pdf.js 6 has no eval path. Text only: no fonts, no XFA, no scripting.
    const task = pdfjs.getDocument({
      data: new Uint8Array(await file.arrayBuffer()),
      disableFontFace: true,
      useSystemFonts: false,
      enableXfa: false,
      stopAtErrors: true,
    });
    const document = await task.promise;
    const pages: string[] = [];
    const count = Math.min(document.numPages, RESUME_PDF_MAX_PAGES);
    for (let number = 1; number <= count; number++) {
      const content = await (await document.getPage(number)).getTextContent();
      pages.push(
        content.items
          .map((item) =>
            "str" in item ? `${item.str}${item.hasEOL ? "\n" : " "}` : "",
          )
          .join("")
          .replace(/[ \t]+\n/g, "\n")
          .trim(),
      );
    }
    await task.destroy();
    const text = pages.join("\n\n").trim();
    return text.replace(/\s/g, "").length < 40
      ? { ok: false, reason: "no_text" }
      : { ok: true, text, truncated: document.numPages > RESUME_PDF_MAX_PAGES };
  } catch {
    return { ok: false, reason: "unreadable" };
  }
}
