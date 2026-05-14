import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import type { Env } from "../types";
import { HealthResponseSchema, ErrorResponseSchema } from "../schemas/responses";
import { bearerAuth } from "../lib/auth";

const route = createRoute({
  method: "get",
  path: "/",
  tags: ["health"],
  description: "Health check endpoint",
  responses: {
    200: {
      description: "OK",
      content: { "application/json": { schema: HealthResponseSchema } },
    },
    401: {
      description: "Unauthorized",
      content: { "application/json": { schema: ErrorResponseSchema } },
    },
    429: {
      description: "Too Many Requests",
      content: { "application/json": { schema: ErrorResponseSchema } },
    },
  },
});

export function registerRootRoute(app: OpenAPIHono<{ Bindings: Env }>) {
  app.use("/", bearerAuth);
  app.openapi(route, (c) => {
    return c.json({ message: "Hello from Cloudflare Worker (Hono)" });
  });
}
