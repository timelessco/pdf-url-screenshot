# PDF Screenshot Worker

Cloudflare Worker port of the Fastify PDF thumbnail service. Same public API contract — drop-in replacement for the Hetzner version.

## Stack

- **Hono** + `@hono/zod-openapi` + `@hono/swagger-ui`
- **mupdf** (WASM) for PDF → PNG rendering
- **R2 binding** for storage (no AWS SDK, no credentials)
- **Rate Limiting binding** (Cloudflare native)
- **Bearer auth** via comma-separated `API_KEYS` secret

## Setup

```bash
cd worker
npm install
cp .dev.vars.example .dev.vars   # fill in API_KEYS for local dev
```

## Run locally

```bash
npm run dev
```

Defaults to `http://localhost:8787`.

## Deploy

```bash
# one-time: set the API_KEYS secret for the deployed worker
npx wrangler secret put API_KEYS

# deploy
npm run deploy
```

## Endpoints

- `GET /` — health check (auth required)
- `POST /upload/pdf-screenshot` — `{ url, userId }` → `{ success, path, publicUrl }`
- `GET /docs` — Swagger UI (public)
- `GET /openapi.json` — OpenAPI spec

## Bindings (wrangler.toml)

- `BUCKET` — R2 bucket (default: `recollect`)
- `GLOBAL_RATE_LIMIT` — 100 req / 60s per IP
- `PDF_RATE_LIMIT` — 10 req / 60s per IP

> ⚠️ The CF Rate Limiting binding only supports 10s / 60s periods. The original Hetzner config used 10 req / **hour** for the PDF endpoint — that can't be expressed natively. Use a KV-backed counter or Durable Object if hour-window limiting is required.

## Quick smoke test

```bash
# health
curl http://localhost:8787/ -H "Authorization: Bearer local-test-key-1"

# render
curl -X POST http://localhost:8787/upload/pdf-screenshot \
  -H "Authorization: Bearer local-test-key-1" \
  -H "Content-Type: application/json" \
  -d '{"url":"https://example.com/sample.pdf","userId":"test-user"}'
```

## Known risks to validate

- **mupdf WASM under workerd**: confirm the package loads. If it ships as Node-only, switch to a Worker-friendly fork or `@cf-wasm/photon`-style alternative.
- **128 MB memory ceiling**: high-DPI or large PDFs may OOM. Tune `RENDER_SCALE` in `src/lib/pdf-render.ts`.
- **30s CPU limit (paid plan)**: stress test with a 200-page complex PDF.
- **Rendering fidelity**: MuPDF output differs from `pdfjs-dist` + Cairo. Compare 20–50 real thumbnails before cutover.
