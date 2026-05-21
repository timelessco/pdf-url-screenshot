import { createCanvas } from "canvas";
// @ts-ignore — legacy build is CJS, imported as default in Node ESM
import pdfjsLib from "pdfjs-dist/legacy/build/pdf.js";

const RENDER_SCALE = 1.5;

export async function renderPdfFirstPage(pdfBytes: Uint8Array): Promise<Buffer> {
  const loadingTask = pdfjsLib.getDocument({
    data: pdfBytes,
    disableAutoFetch: true,
    isEvalSupported: false,
  });

  const pdf = await loadingTask.promise;
  try {
    if (pdf.numPages < 1) {
      throw new Error("PDF has no pages");
    }
    const page = await pdf.getPage(1);
    const viewport = page.getViewport({ scale: RENDER_SCALE });

    const canvas = createCanvas(viewport.width, viewport.height);
    const context = canvas.getContext("2d");

    await page.render({
      canvasContext: context as unknown as CanvasRenderingContext2D,
      viewport,
    }).promise;

    return canvas.toBuffer("image/png");
  } finally {
    await pdf.cleanup();
    await pdf.destroy();
  }
}
