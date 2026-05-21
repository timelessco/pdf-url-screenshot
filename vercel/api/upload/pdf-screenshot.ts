import type { VercelRequest, VercelResponse } from "@vercel/node";
import { checkBearerAuth } from "../_lib/auth.js";
import { renderPdfFirstPage } from "../_lib/pdf-render.js";
import { getPublicUrl, uploadObject } from "../_lib/r2-upload.js";
import { checkGlobalRateLimit, checkPdfRateLimit } from "../_lib/rate-limit.js";
import { PdfScreenshotRequestSchema } from "../_lib/schemas.js";

function deriveThumbnailKey(url: string, userId: string): string {
  const decodedName = decodeURIComponent(
    url?.split("/").pop()?.split("?")[0]?.split("#")[0] ?? "file.pdf",
  );
  const baseName = decodedName.replace(/\.pdf$/iu, "");
  return `pdf_thumbnails/${userId}/thumb-${baseName}.png`;
}

function getClientKey(req: VercelRequest): string {
  const xff = req.headers["x-forwarded-for"];
  if (typeof xff === "string" && xff.length > 0) return xff.split(",")[0].trim();
  if (Array.isArray(xff) && xff.length > 0) return xff[0];
  return req.socket?.remoteAddress ?? "unknown";
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ success: false, error: "Method Not Allowed" });
  }

  const auth = checkBearerAuth(req.headers.authorization);
  if (!auth.ok) return res.status(auth.status).json(auth.body);

  const clientKey = getClientKey(req);

  const globalGate = await checkGlobalRateLimit(clientKey);
  if (!globalGate.ok) return res.status(globalGate.status).json(globalGate.body);

  const pdfGate = await checkPdfRateLimit(clientKey);
  if (!pdfGate.ok) return res.status(pdfGate.status).json(pdfGate.body);

  const parsed = PdfScreenshotRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      success: false,
      error: "Invalid request body",
      details: parsed.error.message,
    });
  }
  const { url, userId } = parsed.data;

  let pdfResponse: Response;
  try {
    console.log(`Fetching PDF from URL: ${url}`);
    pdfResponse = await fetch(url);
  } catch (error) {
    console.error("PDF fetch failed", error);
    return res.status(500).json({
      success: false,
      error: "Failed to fetch PDF from url",
      details: error instanceof Error ? error.message : String(error),
    });
  }

  if (!pdfResponse.ok) {
    return res.status(400).json({
      success: false,
      error: "Failed to fetch PDF from url",
    });
  }

  const pdfBytes = new Uint8Array(await pdfResponse.arrayBuffer());

  let pngBytes: Buffer;
  try {
    console.log(`Rendering PDF page 1 (${pdfBytes.byteLength} bytes)`);
    pngBytes = await renderPdfFirstPage(pdfBytes);
  } catch (error) {
    console.error("PDF render failed", error);
    return res.status(500).json({
      success: false,
      error: "Failed to render PDF page",
      details: error instanceof Error ? error.message : String(error),
    });
  }

  const key = deriveThumbnailKey(url, userId);

  try {
    console.log(`Uploading thumbnail to R2: ${key}`);
    await uploadObject(key, pngBytes, "image/png");
  } catch (error) {
    console.error("R2 upload failed", error);
    return res.status(500).json({
      success: false,
      error: "Failed to upload thumbnail to R2",
      details: error instanceof Error ? error.message : String(error),
    });
  }

  return res.status(200).json({
    success: true,
    path: key,
    publicUrl: getPublicUrl(key),
  });
}
