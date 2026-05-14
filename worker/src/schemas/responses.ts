import { z } from "@hono/zod-openapi";

export const ErrorResponseSchema = z.object({
  success: z.literal(false),
  error: z.string(),
  details: z.string().optional(),
});

export const SuccessResponseSchema = z.object({
  success: z.literal(true),
  path: z.string().openapi({ description: "R2 storage path of the thumbnail" }),
  publicUrl: z.string().openapi({ description: "Public URL to access the thumbnail" }),
});

export const HealthResponseSchema = z.object({
  message: z.string(),
});

export const PdfScreenshotRequestSchema = z.object({
  url: z.string().openapi({ description: "URL of the PDF file to process" }),
  userId: z.string().openapi({ description: "User ID for organizing thumbnails in user-specific folders" }),
});
