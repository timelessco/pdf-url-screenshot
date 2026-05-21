# Vercel Migration — PDF URL Screenshot

**Outcome:** the service now ships in two shapes — the original Fastify server (self-hosted, currently on Hetzner) and a Vercel serverless function (`vercel/`). Both render identically and write to the same R2 bucket.

**Original production:** Fastify (Node.js) on a long-running server, using `pdfjs-dist` + `canvas` to rasterize a PDF's first page, then uploading to Cloudflare R2 via `@aws-sdk/client-s3`.

This document is the historical log of how we got to the Vercel path: what we tried, what broke, what we kept. The Cloudflare Workers experiment in `worker/` is preserved here for context — it's shelved and not part of the supported deploy surface (see the README for that). If you only want to deploy or operate the service, the README is enough — this doc is for the next person who asks "why is it built this way?"

---

## Findings so far

### Attempt 1 — Cloudflare Workers + `mupdf` npm package

The `worker/` directory is a Hono + `mupdf` port. We tested it locally with `wrangler dev` against the current `worker/` code. **It does not work on Cloudflare Workers**, in either compatibility mode:

#### Mode A: no `nodejs_compat`
Build fails at bundle time:

```
✘ ERROR  Build failed with 1 error:
  ✘ ERROR  Could not resolve "module"
      node_modules/mupdf/dist/mupdf-wasm.js:1:307:
      1 │ ...eateRequire:_}=await import("module");var r=_(import.meta.url)}v...
    The package "module" wasn't found on the file system but is built into node.
    - Add the "nodejs_compat" compatibility flag to your project.
```

`mupdf-wasm.js` does `await import("module")` to grab `createRequire`. Without `nodejs_compat`, esbuild/workerd can't resolve `node:module` and the worker won't bundle.

#### Mode B: `compatibility_flags = ["nodejs_compat"]`
Bundle succeeds, but the worker fails to **start**:

```
✘ ERROR  service core:user:pdf-screenshot: Uncaught TypeError:
  The argument 'path' The argument must be a file URL object, a file URL string,
  or an absolute path string. Received 'undefined'
    at null.<anonymous> (node:module:34:15) in createRequire
    at null.<anonymous> (index.js:10339:13) in _
```

`mupdf` detects `process.versions.node` and goes down the Node code path, calling `createRequire(import.meta.url)`. In workerd, `import.meta.url` is `undefined`, so `createRequire` throws on the spot — before any request is handled. The worker process can't boot.

#### Root cause

The `mupdf` npm package is shipped as a Node-only build. Its WASM loader hard-codes `createRequire(import.meta.url)` for resolving sibling `.wasm` files. There is **no flag combination on Cloudflare Workers that makes this work** — Node-mode breaks at runtime, browser-mode is never selected because `process.versions.node` is present.

### Other findings

- `worker/package.json` was bumped to `wrangler@^4.90.1` (was `^3.78.0`) — wrangler 4 is required for the current worker config; v3 wouldn't load nicely.
- All the non-PDF parts of the Worker port look fine: Hono + zod-openapi route, R2 binding, custom bearer auth, two `unsafe.bindings` rate limits (global + per-route), Swagger UI at `/docs`.
- Rate limit bindings are marked as `Unsafe Metadata` in `wrangler dev` (they only run remote) — they aren't the blocker.
- The repo today bundles two parallel implementations: the production Fastify server at the repo root, and the scaffolded Worker under `worker/`. We can keep the root server running while we figure out the serverless path.

---

## Options for serverless

There are three viable directions. We should pick one before writing more code.

### Option 1 — Cloudflare Workers + Browser Rendering API

Cloudflare's Browser Rendering binding gives a Worker a managed Puppeteer/Chromium. Chrome renders PDFs natively, so the flow becomes:

1. Worker receives the request, validates auth + rate limits.
2. Open `https://...pdf` in headless Chrome via the `BROWSER` binding.
3. Call `page.screenshot()` (or PDF → image via the built-in viewer) to get a PNG of page 1.
4. Upload to R2.

**Pros**
- Fully native to Cloudflare Workers — fits the work already done in `worker/`.
- No `mupdf`-style WASM/Node hacks.
- Same R2 + rate-limit bindings we already wired up.

**Cons**
- Browser Rendering is a paid binding (separate from Workers); pricing is per-browser-second, more expensive than raw mupdf rendering.
- Cold-start of the headless browser adds latency vs. WASM rendering.
- We lose direct control of render resolution / page-fit; have to script the screenshot.

### Option 2 — Vercel Functions (Node.js runtime) + `mupdf`

Vercel Functions on the **Node runtime** are real Node — `mupdf` should run as-is because that's what it was built for. The flow is:

1. Single `api/upload/pdf-screenshot.ts` function (or a small Hono / Fastify-on-Vercel app).
2. Reuse `worker/src/lib/pdf-render.ts` almost verbatim (it's already mupdf-based).
3. Talk to R2 with `@aws-sdk/client-s3` (the same client the root server already uses) since there's no native R2 binding on Vercel.
4. Auth via existing bearer header logic; rate limit via Upstash/Vercel KV or a Vercel Marketplace add-on.

**Pros**
- Smallest code change — render code already exists and is known to work in Node.
- Vercel Functions are full serverless: pay per invocation, no PM2.
- Node runtime supports the WASM + `createRequire` pattern with zero workarounds.

**Cons**
- Lose the R2 binding ergonomics — back to signed S3 calls.
- Need to bring our own rate-limit primitive (no equivalent of CF's `RateLimit` binding).
- Cold starts on the Node runtime, especially with the mupdf WASM module loading per cold start.
- The current root code uses `pdfjs-dist` + `canvas`. `canvas` needs native Cairo bindings; switching to `mupdf` on Vercel is cleaner.

### Option 3 — Hybrid: CF Worker as gateway, Vercel Function (or other) for rendering

The Worker does auth, rate limiting, and R2 upload. It POSTs the PDF bytes (or URL) to a small "render-only" function on Vercel (or a Lambda/Fly machine). That function does the mupdf render and returns the PNG bytes.

**Pros**
- Keeps the Worker side serverless and cheap.
- Render service is small and trivially replaceable later.
- We can co-locate auth/rate-limit at the edge.

**Cons**
- Two deploy targets to manage.
- An extra network hop per request.
- Probably overkill until we have a reason to split concerns.

---

## Recommendation

Try **Option 2 (Vercel Functions + mupdf)** first. Reasoning:

- We already have working mupdf code in `worker/src/lib/pdf-render.ts`; on Vercel's Node runtime it should just run.
- It eliminates the Cloudflare Workers WASM-loader blocker entirely.
- It's the lowest-effort path to "this works serverless end to end".
- If cold-start latency or pricing becomes a problem, **Option 1** (CF Workers + Browser Rendering) is still on the table — and the routes/auth/rate-limit code from `worker/` is largely reusable.

If the user prefers to stay on Cloudflare exclusively, fall back to **Option 1**.

---

## Plan (Option 2 — Vercel Functions)

1. **Scaffold a Vercel project** at the repo root (or a new `api/` directory) with `vercel.json` + a single function `api/upload/pdf-screenshot.ts`.
2. **Reuse the render logic** from `worker/src/lib/pdf-render.ts` (mupdf-based).
3. **Port the R2 upload** path: swap the CF R2 binding for `@aws-sdk/client-s3` (we already use this in the Fastify code at the root — copy from `r2Client.ts`).
4. **Auth**: lift the bearer-token check from `worker/src/lib/auth.ts` into a small `withAuth` helper.
5. **Rate limiting**: start with Upstash Redis (free tier, Vercel Marketplace integration) using `@upstash/ratelimit`; mirror the two tiers (`global` + `pdf-screenshot`).
6. **Local dev**: `vercel dev` for end-to-end testing; verify that mupdf's WASM loader works in the Node runtime here (this is the load-bearing assumption — confirm before doing the rest).
7. **Deploy a preview** with `vercel deploy`; smoke-test against a real PDF URL; verify R2 object is written.
8. **Cut over**: once verified, point traffic at the Vercel URL, decommission PM2/Fastify.

### Open questions to resolve before step 6
- Does `mupdf` initialize cleanly in Vercel's Node 20 runtime under Fluid Compute? (Almost certainly yes, but worth a 10-minute spike.)
- Function size budget — mupdf's WASM blob is ~10 MB; check this fits inside Vercel's bundle limit.
- Cold start budget — measure first-render latency; if >2s consistently, consider warming or moving to Browser Rendering.

---

## Plan (Option 1 — Cloudflare Workers + Browser Rendering, fallback)

1. Add a `[browser]` binding in `worker/wrangler.toml`.
2. Replace `worker/src/lib/pdf-render.ts` with a Puppeteer-driven implementation: open the PDF URL, `page.screenshot({ clip: ... })` the first page.
3. Drop `mupdf` from `worker/package.json`.
4. Everything else in `worker/` (Hono routes, R2 binding, auth, rate limit) stays as-is.
5. Deploy with `wrangler deploy`; smoke-test; compare cost vs. expected traffic.

---

## Decision log

### 2026-05-20 — Adopted Option 2 (Vercel + pdfjs-dist + @napi-rs/canvas)

A tweet from @pontusab (Apr 23 2025) showed exactly this pattern in production. Two changes from the original Option 2 sketch:

- **Drop mupdf in favour of `pdfjs-dist` + `@napi-rs/canvas`.** Our current Fastify server already runs `pdfjs-dist 3.4.120` + `canvas` 3.x in production, so we're lifting battle-tested code rather than learning a new renderer. `@napi-rs/canvas` replaces Cairo `canvas` because its prebuilt napi binaries deploy cleanly inside Vercel function bundles.
- **Keep the R2 upload + `publicUrl` response shape.** The tweet's "cache in Vercel CDN" angle would require streaming PNG bytes from the function; we want existing clients to keep working unchanged. R2 already sits behind Cloudflare and is cheap to read from.

### 2026-05-20 — Scaffold of `vercel/` complete; renderer proven locally

Layout:
```
vercel/
├── api/upload/pdf-screenshot.ts        # default-export handler
├── api/_lib/{pdf-render,r2-upload,auth,rate-limit,schemas}.ts
├── scripts/{smoke-render,smoke-handler}.mjs  # local validation
├── package.json, vercel.json, tsconfig.json, .env.example
```

Notes / gotchas discovered while scaffolding:

- **pdfjs legacy build is CJS.** In a `"type": "module"` package, the right import is `import pdfjsLib from "pdfjs-dist/legacy/build/pdf.js"`. `import * as` gives you a module-namespace object where `getDocument` lives on `.default`, not the top level (initial attempt failed with `pdfjsLib.getDocument is not a function`).
- **`@napi-rs/canvas` works as a drop-in for pdfjs's render path.** No custom `CanvasFactory` needed for the single-page render case — just pass the 2d context to `page.render({ canvasContext, viewport })`, same as the existing Fastify code.
- **cMaps and standard fonts.** `vercel.json` declares `includeFiles: "node_modules/pdfjs-dist/{cmaps,standard_fonts}/**"` so they ship in the function bundle. For documents that reference these (CJK, embedded fonts), pdfjs will need the right `cMapUrl`/`standardFontDataUrl` at runtime; the smoke document doesn't exercise them — confirm with a CJK PDF before cutover.
- **`vercel.json` runtime pin.** Used `"runtime": "@vercel/node@5.1.0"` in `functions["api/**/*.ts"]` (the new shape; the legacy `runtime: "nodejs20.x"` is no longer required at this level when @vercel/node ≥ 3).

Local validation runs (`vercel/` cwd):

| Step | Command | Result |
| --- | --- | --- |
| Install deps | `npm install` | 383 packages, no install errors |
| Renderer smoke (14-page Mozilla sample PDF) | `node scripts/smoke-render.mjs` | fetched 1,016,315 B in 325ms; pdfjs loaded 14 pages in **78ms**; first page → 489,450-byte PNG in **106ms** |
| Handler guard-branches | `npx tsx scripts/smoke-handler.mjs` | 405 / 401 / 401 / 400 — all four checks ✅ |
| Typecheck | `npx tsc --noEmit` | 0 errors |

What is **not** yet verified:

- Full happy-path against real R2 (need real credentials in `.env`, then `vercel dev`).
- Vercel cold-start latency for the first invocation (need a preview deploy).
- Upstash-backed rate limiting under real load (Upstash env vars not provisioned yet — module no-ops with a warning when missing, by design).

### 2026-05-20 — First Vercel preview deploy

Linked `vercel/` to a Vercel project `abhishekmgs-projects/pdf-screenshot` (CLI v54.2.0). Three deploys before the function was healthy end-to-end:

1. **Node 24.x default rejected.** `@vercel/node@5.1.0` requires Node 22.x. Fix: pin `"engines": { "node": "22.x" }` in `vercel/package.json`.
2. **`Cannot find module 'canvas'`** at function load. `pdfjs-dist@3.4.120` legacy build does an unconditional `require("canvas")`. Despite picking `@napi-rs/canvas` originally to dodge Cairo headaches, the legacy pdfjs build only knows about `canvas`. Fix: drop `@napi-rs/canvas`, add `canvas@3.2.0` (same version the production Fastify server uses). Vercel's build pulls the right prebuilt linux-x64 binary automatically.
3. **`Setting up fake worker failed: Cannot find module './pdf.worker.js'`.** pdfjs's "fake worker" tries to dynamically import `pdf.worker.js` next to `pdf.js` at runtime, but Vercel's tracer didn't include it. Fix: broaden `includeFiles` in `vercel.json` from `node_modules/pdfjs-dist/{cmaps,standard_fonts}/**` to `node_modules/pdfjs-dist/**` so the worker file ships with the function. Bundle size impact: small (a few MB).

After fix #3, full happy path runs end-to-end on a preview deploy:

- `POST /api/upload/pdf-screenshot` with a real PDF URL → 500 `"Missing R2_MAIN_BUCKET_NAME"`. Meaning fetch + pdfjs init + render to PNG all succeeded; only the R2 upload step (rightly) failed because env vars aren't provisioned yet.
- Cold-start + full render path: ~2.1s for the Mozilla 14-page sample PDF. Acceptable.

Also dropped `memory: 1024` from `vercel.json` — ignored under Active CPU billing per the deploy warning.

### 2026-05-21 — End-to-end serverless deployment proven on Vercel ✅

After env vars provisioned (`API_KEYS`, five `R2_*`), preview deploy `pdf-screenshot-oaffna860-abhishekmgs-projects.vercel.app` returns 200 on the happy path:

```
POST /api/upload/pdf-screenshot
Authorization: Bearer <key>
{ "url": "https://.../sample.pdf", "userId": "test-user" }
→ 200 in 2.7s
{ "success": true, "path": "pdf_thumbnails/test-user/thumb-compressed.tracemonkey-pldi-09.png",
  "publicUrl": "https://media.recollect.so/..." }
```

PNG verified in R2 (503,810 bytes, 918×1188, served by Cloudflare). Auth-rejection path (`401` without bearer) also confirmed live.

Gotcha worth remembering: **the Vercel dashboard "Redeploy" button reuses the original deployment's artifacts** — env-var changes apply, but code changes don't. To pick up new local code (e.g., the `engines.node` pin), run `vercel deploy` fresh.

### Next steps

1. `vercel deploy --prod` to publish.
2. Add the same env vars to `production` scope (currently only `preview` is set).
3. Cutover: point clients at the production URL, retire PM2/Fastify, archive `worker/`.
4. Optional: add Upstash for real rate limiting (currently no-op with warning).

---

## Why Vercel works but Cloudflare Workers couldn't

This service is "render a PDF page to PNG, upload to R2." That sounds platform-agnostic, but the rendering step has hard requirements that decide the platform for us.

### The three things our renderer needs

1. **A working `node-canvas`.** pdfjs draws into a 2D canvas; in Node that means the `canvas` npm package, which is a native binding to **Cairo** (a C graphics library). It ships as a precompiled `.node` file plus `.dylib`/`.so` shared libraries.
2. **`require()` against the local `node_modules/` tree at runtime.** `pdfjs-dist@3.4.120`'s legacy build does `require("canvas")` and `require("./pdf.worker.js")` *when it's loaded*, not at bundle time.
3. **A normal Node.js process** — `process`, `Buffer`, `fs`, `path`, full ES2022, dynamic `import()` — to host all of the above.

### Vercel Functions give us all three for free

Vercel's Node runtime (`@vercel/node@5.1.0`) is just **Node 22 in a Linux container**:
- Native bindings: the build picks the right prebuilt `linux-x64` binary for `canvas` and packages it next to the function. At runtime the function `dlopen`s it like on your laptop.
- `require()`: same module resolution as your dev machine. `pdfjs-dist`'s `require("canvas")` resolves to the binding above; `require("./pdf.worker.js")` resolves to a sibling file we shipped via `includeFiles`.
- A real Node sandbox: our renderer module is the same code that runs in `vercel/scripts/smoke-render.mjs` locally.

The cost we pay: ~2–3s **cold start** (loading pdfjs + Cairo + the worker file) and a larger function bundle (full `pdfjs-dist` directory + Cairo binaries). For an occasional thumbnail endpoint that's a clean trade.

### Why Cloudflare Workers couldn't do the same thing

Workers don't run on Node. They run on **workerd**, a V8 isolate runtime that exposes browser-style APIs (`fetch`, `Request`, `Response`, Web Streams, Web Crypto). It does not:

- Run native code. No `dlopen`, no `.node` files. `canvas` cannot exist in this environment, period.
- Provide a Node-style module system. `require` and `import.meta.url` are partial fictions even under `nodejs_compat`.
- Have a real filesystem. Code is bundled at deploy time; there's no `node_modules/` to walk at runtime.

That's why the `worker/` port had to swap out the renderer entirely for `mupdf` (WASM, no native code) — and then **`mupdf` itself failed**, in both compatibility modes, because the npm package was built for Node and tries `createRequire(import.meta.url)` on load to find its sibling `.wasm` file. Without `nodejs_compat` it can't bundle; with it, workerd sets `import.meta.url` to `undefined` and `createRequire` throws before the worker can serve a single request.

In other words: anything that does "find a file next to me at runtime" — which is most of the Node ecosystem — is structurally broken on Workers. To make this service work on Workers, we'd have to abandon the renderer entirely and use Cloudflare Browser Rendering (a managed headless Chromium) as the renderer. That's a viable Plan B; it just trades a Node compatibility problem for a "paid Puppeteer service" problem.

### The shape of the bet, summarized

| Need | Vercel Functions | Cloudflare Workers |
| --- | --- | --- |
| Run unmodified npm packages built for Node | ✅ | ❌ |
| Use native bindings (Cairo, mupdf wasm-loader, etc.) | ✅ | ❌ |
| Dynamic `require()` / filesystem at runtime | ✅ | ❌ |
| Cold start | ~2–3s | ~5ms |
| Time to first working deploy of *this* service | Hours | Not achievable with our renderer |

We picked Vercel because the cold-start tax is cheap and the time-to-shipping tax was the only one we couldn't pay on Workers.
