# pdf-url-screenshot

## What this project does

Takes a PDF URL and a user ID, downloads the PDF, renders its first page as a PNG thumbnail, and uploads the result to Cloudflare R2. Returns the public URL of the thumbnail.

Thumbnails are stored at `pdf_thumbnails/{userId}/thumb-{filename}.png`.

## Two deploy paths

| Path | What | Status |
| --- | --- | --- |
| **Root (`index.ts`, `routes/`)** | Fastify server, PM2-managed, runs on Hetzner | Production today |
| **`vercel/`** | Vercel Function (Node 22), `pdfjs-dist` + `canvas`, R2 via S3 SDK | Active — preview deploy verified end-to-end |

Both render the same way and write to the same R2 bucket, so output is interchangeable.

## Commands

### Fastify (root)
```bash
npm run dev          # dev mode
npm run build        # tsc
npm run pm2:start    # production via PM2
npm run pm2:logs     # tail logs
```

### Vercel (`vercel/`)
```bash
cd vercel
npm install
node scripts/smoke-render.mjs       # renderer-only sanity (no R2/Vercel needed)
npx tsx scripts/smoke-handler.mjs   # handler guard-branch checks
npx tsc --noEmit                    # typecheck
npm run dev                         # vercel dev (needs `vercel link` + .env)
npm run deploy                      # preview deploy
npm run deploy:prod                 # production deploy
```

## Environment

| Variable | Used by |
| --- | --- |
| `API_KEYS` | Fastify, Vercel — comma-separated bearer tokens |
| `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_MAIN_BUCKET_NAME`, `R2_PUBLIC_BUCKET_URL` | Both |
| `PORT`, `SERVER_URL` | Fastify only |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | Vercel only — rate-limit backing store. If unset, limiter no-ops with a warning. |

Templates: `env.example` (root) and `vercel/.env.example`.

## Useful pointers

- API contract is identical between the two deploys: `POST /upload/pdf-screenshot` (Fastify) and `POST /api/upload/pdf-screenshot` (Vercel) with `{ url, userId }` body and `{ success, path, publicUrl }` response.
- Rendering details (pdfjs config, canvas scale 1.5×, PNG output) live in `routes/upload/pdf-screenshot.ts` (Fastify) and `vercel/api/_lib/pdf-render.ts` (Vercel) — keep them in sync if you change one.
- For the full Vercel migration log — pinning Node 22, why `canvas` over `@napi-rs/canvas`, `includeFiles` for `pdf.worker.js`, etc. — see [`docs/serverless-migration.md`](docs/serverless-migration.md).
