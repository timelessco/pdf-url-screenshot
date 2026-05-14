export type PdfScreenshotRequest = {
  url: string;
  userId: string;
};

export type PdfScreenshotResponse = {
  publicUrl?: string;
  path?: string;
  success: boolean;
  error?: string;
  details?: string;
};

export type Env = {
  BUCKET: R2Bucket;
  GLOBAL_RATE_LIMIT: RateLimit;
  PDF_RATE_LIMIT: RateLimit;
  NODE_ENV: string;
  R2_PUBLIC_BUCKET_URL: string;
  SERVER_URL: string;
  API_KEYS: string;
};

type RateLimit = {
  limit: (options: { key: string }) => Promise<{ success: boolean }>;
};
