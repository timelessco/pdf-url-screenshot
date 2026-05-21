// Smoke test the handler's guard branches without needing real R2 creds.
// Run: npx tsx scripts/smoke-handler.mjs
process.env.API_KEYS = "smoke-key";
// Deliberately omit R2 + Upstash env so we don't try real network on the happy path.

const { default: handler } = await import("../api/upload/pdf-screenshot.ts");

function makeRes() {
  let statusCode = 200;
  let payload;
  const headers = {};
  return {
    setHeader(k, v) { headers[k] = v; },
    status(c) { statusCode = c; return this; },
    json(p) { payload = p; return this; },
    get _result() { return { statusCode, headers, payload }; },
  };
}

async function call(req) {
  const res = makeRes();
  await handler(req, res);
  return res._result;
}

function assertEq(label, got, want) {
  const ok = got === want;
  console.log(`${ok ? "✅" : "❌"} ${label}: got ${got}, want ${want}`);
  if (!ok) process.exitCode = 1;
}

const baseReq = (over = {}) => ({
  method: "POST",
  headers: { authorization: "Bearer smoke-key" },
  body: { url: "https://example.test/x.pdf", userId: "u1" },
  socket: { remoteAddress: "127.0.0.1" },
  ...over,
});

assertEq("wrong method → 405", (await call({ method: "GET", headers: {}, body: {}, socket: {} })).statusCode, 405);
assertEq("missing auth → 401", (await call(baseReq({ headers: {} }))).statusCode, 401);
assertEq("wrong token → 401", (await call(baseReq({ headers: { authorization: "Bearer nope" } }))).statusCode, 401);
assertEq("bad body → 400", (await call(baseReq({ body: { foo: "bar" } }))).statusCode, 400);
