import * as mupdf from "mupdf";

const RENDER_SCALE = 1.5;

export async function renderPdfFirstPage(pdfBytes: Uint8Array): Promise<Uint8Array> {
  const doc = mupdf.Document.openDocument(pdfBytes, "application/pdf");
  try {
    if (doc.countPages() < 1) {
      throw new Error("PDF has no pages");
    }
    const page = doc.loadPage(0);
    const matrix = mupdf.Matrix.scale(RENDER_SCALE, RENDER_SCALE);
    const pixmap = page.toPixmap(matrix, mupdf.ColorSpace.DeviceRGB, false, true);
    const pngBytes = pixmap.asPNG();
    pixmap.destroy();
    page.destroy();
    return new Uint8Array(pngBytes);
  } finally {
    doc.destroy();
  }
}
