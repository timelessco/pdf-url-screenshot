import type { MiddlewareHandler } from "hono";
import type { Env } from "../types";

function clientKey(c: Parameters<MiddlewareHandler>[0]): string {
  return (
    c.req.header("cf-connecting-ip") ??
    c.req.header("x-forwarded-for")?.split(",")[0]?.trim() ??
    "unknown"
  );
}

export function rateLimit(
  binding: "GLOBAL_RATE_LIMIT" | "PDF_RATE_LIMIT",
): MiddlewareHandler<{ Bindings: Env }> {
  return async (c, next) => {
    const limiter = c.env[binding];
    if (!limiter) return next();
    const { success } = await limiter.limit({ key: `${binding}:${clientKey(c)}` });
    if (!success) {
      return c.json(
        {
          statusCode: 429,
          error: "Too Many Requests",
          message: "Rate limit exceeded. Try again later.",
        },
        429,
      );
    }
    return next();
  };
}
