import type { MiddlewareHandler } from "hono";
import type { Env } from "../types";

export function parseApiKeys(raw: string | undefined): Set<string> {
  if (!raw) return new Set();
  return new Set(
    raw.split(",").map((k) => k.trim()).filter((k) => k.length > 0),
  );
}

export const bearerAuth: MiddlewareHandler<{ Bindings: Env }> = async (c, next) => {
  const apiKeys = parseApiKeys(c.env.API_KEYS);
  if (apiKeys.size === 0) {
    console.warn("[Auth] No API keys configured; allowing request");
    return next();
  }

  const header = c.req.header("Authorization");
  const token = header?.startsWith("Bearer ") ? header.slice("Bearer ".length).trim() : null;
  if (!token || !apiKeys.has(token)) {
    return c.json(
      {
        statusCode: 401,
        error: "Unauthorized",
        message: 'Invalid or missing API key. Include "Authorization: Bearer YOUR_API_KEY" header.',
      },
      401,
    );
  }
  return next();
};
