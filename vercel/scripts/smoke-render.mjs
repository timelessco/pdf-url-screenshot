// Smoke test: validates that pdfjs-dist + @napi-rs/canvas can render a PDF in Node.
// Run: node scripts/smoke-render.mjs
import { writeFileSync } from "node:fs";
import { createCanvas } from "canvas";
import pdfjsLib from "pdfjs-dist/legacy/build/pdf.js";

const PDF_URL = process.env.PDF_URL ?? "https://raw.githubusercontent.com/mozilla/pdf.js/master/web/compressed.tracemonkey-pldi-09.pdf";
const SCALE = 1.5;

const t0 = performance.now();
const res = await fetch(PDF_URL);
if (!res.ok) {
  console.error("fetch failed", res.status, res.statusText);
  process.exit(1);
}
const pdfBytes = new Uint8Array(await res.arrayBuffer());
console.log(`fetched ${pdfBytes.byteLength} bytes in ${(performance.now() - t0).toFixed(0)}ms`);

const t1 = performance.now();
const pdf = await pdfjsLib.getDocument({
  data: pdfBytes,
  disableAutoFetch: true,
  isEvalSupported: false,
}).promise;
console.log(`pdf loaded (${pdf.numPages} page(s)) in ${(performance.now() - t1).toFixed(0)}ms`);

const t2 = performance.now();
const page = await pdf.getPage(1);
const viewport = page.getViewport({ scale: SCALE });
const canvas = createCanvas(viewport.width, viewport.height);
const context = canvas.getContext("2d");
await page.render({ canvasContext: context, viewport }).promise;
const png = canvas.toBuffer("image/png");
console.log(`rendered ${png.byteLength} bytes in ${(performance.now() - t2).toFixed(0)}ms`);

const out = "/tmp/pdf-render-smoke.png";
writeFileSync(out, png);
console.log(`wrote ${out}`);

await pdf.cleanup();
await pdf.destroy();
