import { z } from "zod";

export const PdfScreenshotRequestSchema = z.object({
  url: z.string().url(),
  userId: z.string().min(1),
});

export type PdfScreenshotRequest = z.infer<typeof PdfScreenshotRequestSchema>;

export interface PdfScreenshotSuccess {
  success: true;
  path: string;
  publicUrl: string;
}

export interface PdfScreenshotFailure {
  success: false;
  error: string;
  details?: string;
}

export type PdfScreenshotResponse = PdfScreenshotSuccess | PdfScreenshotFailure;
