function parseApiKeys(raw: string | undefined): Set<string> {
  if (!raw) return new Set();
  return new Set(
    raw.split(",").map((k) => k.trim()).filter((k) => k.length > 0),
  );
}

export type AuthResult = { ok: true } | { ok: false; status: 401; body: AuthErrorBody };

export interface AuthErrorBody {
  statusCode: 401;
  error: "Unauthorized";
  message: string;
}

export function checkBearerAuth(authHeader: string | null | undefined): AuthResult {
  const apiKeys = parseApiKeys(process.env.API_KEYS);
  if (apiKeys.size === 0) {
    console.warn("[Auth] No API keys configured; allowing request");
    return { ok: true };
  }

  const token = authHeader?.startsWith("Bearer ")
    ? authHeader.slice("Bearer ".length).trim()
    : null;

  if (!token || !apiKeys.has(token)) {
    return {
      ok: false,
      status: 401,
      body: {
        statusCode: 401,
        error: "Unauthorized",
        message:
          'Invalid or missing API key. Include "Authorization: Bearer YOUR_API_KEY" header.',
      },
    };
  }

  return { ok: true };
}
