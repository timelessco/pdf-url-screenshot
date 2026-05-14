import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import type { Env } from "../types";
import {
  ErrorResponseSchema,
  PdfScreenshotRequestSchema,
  SuccessResponseSchema,
} from "../schemas/responses";
import { bearerAuth } from "../lib/auth";
import { rateLimit } from "../lib/rate-limit";
import { renderPdfFirstPage } from "../lib/pdf-render";
import { getPublicUrl, uploadObject } from "../lib/r2-upload";

const route = createRoute({
  method: "post",
  path: "/upload/pdf-screenshot",
  tags: ["upload"],
  description: "Generate a thumbnail image from a PDF and upload to R2 storage",
  request: {
    body: {
      content: { "application/json": { schema: PdfScreenshotRequestSchema } },
    },
  },
  responses: {
    200: {
      description: "Thumbnail generated and uploaded",
      content: { "application/json": { schema: SuccessResponseSchema } },
    },
    400: {
      description: "Bad request",
      content: { "application/json": { schema: ErrorResponseSchema } },
    },
    401: {
      description: "Unauthorized",
      content: { "application/json": { schema: ErrorResponseSchema } },
    },
    429: {
      description: "Too Many Requests",
      content: { "application/json": { schema: ErrorResponseSchema } },
    },
    500: {
      description: "Server error",
      content: { "application/json": { schema: ErrorResponseSchema } },
    },
  },
});

function deriveThumbnailKey(url: string, userId: string): string {
  const decodedName = decodeURIComponent(
    url?.split("/").pop()?.split("?")[0]?.split("#")[0] ?? "file.pdf",
  );
  const baseName = decodedName.replace(/\.pdf$/iu, "");
  return `pdf_thumbnails/${userId}/thumb-${baseName}.png`;
}

export function registerPdfScreenshotRoute(app: OpenAPIHono<{ Bindings: Env }>) {
  app.use("/upload/pdf-screenshot", bearerAuth, rateLimit("PDF_RATE_LIMIT"));

  app.openapi(route, async (c) => {
    const { url, userId } = c.req.valid("json");

    let pdfResponse: Response;
    try {
      console.log(`Fetching PDF from URL: ${url}`);
      pdfResponse = await fetch(url);
    } catch (error) {
      console.error("PDF fetch failed", error);
      return c.json(
        {
          success: false as const,
          error: "Failed to fetch PDF from url",
          details: error instanceof Error ? error.message : String(error),
        },
        500,
      );
    }

    if (!pdfResponse.ok) {
      return c.json(
        { success: false as const, error: "Failed to fetch PDF from url" },
        400,
      );
    }

    const arrayBuffer = await pdfResponse.arrayBuffer();
    const pdfBytes = new Uint8Array(arrayBuffer);

    let pngBytes: Uint8Array;
    try {
      console.log(`Rendering PDF page 1 (${pdfBytes.byteLength} bytes)`);
      pngBytes = await renderPdfFirstPage(pdfBytes);
    } catch (error) {
      console.error("PDF render failed", error);
      return c.json(
        {
          success: false as const,
          error: "Failed to render PDF page",
          details: error instanceof Error ? error.message : String(error),
        },
        500,
      );
    }

    const key = deriveThumbnailKey(url, userId);

    try {
      console.log(`Uploading thumbnail to R2: ${key}`);
      await uploadObject(c.env.BUCKET, key, pngBytes, "image/png");
    } catch (error) {
      console.error("R2 upload failed", error);
      return c.json(
        {
          success: false as const,
          error: "Failed to upload thumbnail to R2",
          details: error instanceof Error ? error.message : String(error),
        },
        500,
      );
    }

    return c.json({
      success: true as const,
      path: key,
      publicUrl: getPublicUrl(c.env.R2_PUBLIC_BUCKET_URL, key),
    });
  });
}
