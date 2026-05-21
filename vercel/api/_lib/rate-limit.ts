import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";

let cachedRedis: Redis | null = null;
let cachedGlobalLimiter: Ratelimit | null = null;
let cachedPdfLimiter: Ratelimit | null = null;

function getRedis(): Redis | null {
  if (cachedRedis) return cachedRedis;
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return null;
  cachedRedis = new Redis({ url, token });
  return cachedRedis;
}

function getGlobalLimiter(): Ratelimit | null {
  if (cachedGlobalLimiter) return cachedGlobalLimiter;
  const redis = getRedis();
  if (!redis) return null;
  cachedGlobalLimiter = new Ratelimit({
    redis,
    limiter: Ratelimit.slidingWindow(100, "60 s"),
    prefix: "pdf-screenshot:global",
    analytics: false,
  });
  return cachedGlobalLimiter;
}

function getPdfLimiter(): Ratelimit | null {
  if (cachedPdfLimiter) return cachedPdfLimiter;
  const redis = getRedis();
  if (!redis) return null;
  cachedPdfLimiter = new Ratelimit({
    redis,
    limiter: Ratelimit.slidingWindow(10, "60 s"),
    prefix: "pdf-screenshot:pdf",
    analytics: false,
  });
  return cachedPdfLimiter;
}

export type RateLimitResult =
  | { ok: true }
  | { ok: false; status: 429; body: RateLimitErrorBody };

export interface RateLimitErrorBody {
  statusCode: 429;
  error: "Too Many Requests";
  message: string;
}

async function check(
  limiter: Ratelimit | null,
  key: string,
  scopeLabel: string,
): Promise<RateLimitResult> {
  if (!limiter) {
    console.warn(`[RateLimit:${scopeLabel}] Upstash not configured; allowing request`);
    return { ok: true };
  }
  const { success } = await limiter.limit(key);
  if (success) return { ok: true };
  return {
    ok: false,
    status: 429,
    body: {
      statusCode: 429,
      error: "Too Many Requests",
      message: `Rate limit exceeded (${scopeLabel}). Try again shortly.`,
    },
  };
}

export function checkGlobalRateLimit(clientKey: string): Promise<RateLimitResult> {
  return check(getGlobalLimiter(), clientKey, "global");
}

export function checkPdfRateLimit(clientKey: string): Promise<RateLimitResult> {
  return check(getPdfLimiter(), clientKey, "pdf");
}
