import { OpenAPIHono } from "@hono/zod-openapi";
import { swaggerUI } from "@hono/swagger-ui";
import type { Env } from "./types";
import { rateLimit } from "./lib/rate-limit";
import { registerRootRoute } from "./routes/root";
import { registerPdfScreenshotRoute } from "./routes/pdf-screenshot";

const app = new OpenAPIHono<{ Bindings: Env }>();

app.use("*", rateLimit("GLOBAL_RATE_LIMIT"));

registerRootRoute(app);
registerPdfScreenshotRoute(app);

app.doc("/openapi.json", (c) => ({
  openapi: "3.0.0",
  info: {
    title: "PDF Screenshot API",
    version: "0.1.0",
    description: "Generate thumbnails from PDF URLs and store them in R2",
  },
  servers: [{ url: c.env.SERVER_URL }],
}));

app.get("/docs", swaggerUI({ url: "/openapi.json" }));

export default app;
