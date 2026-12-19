// Shared helpers for the public API: JSON with bigints, CORS, and a simple per-IP rate limit.
// The limit is per server instance (best effort); put a firewall rule in front for hard limits.
const hits = new Map<string, { n: number; reset: number }>();

export function limited(req: Request, perMinute = 30): Response | null {
  // On Vercel, x-vercel-forwarded-for / x-real-ip are set by the platform; x-forwarded-for can carry client-sent values first
  const ip = (req.headers.get("x-vercel-forwarded-for") || req.headers.get("x-real-ip") || req.headers.get("x-forwarded-for")?.split(",").pop() || "anon").trim();
  const now = Date.now();
  const h = hits.get(ip);
  if (!h || h.reset < now) { hits.set(ip, { n: 1, reset: now + 60_000 }); if (hits.size > 5000) hits.clear(); return null; }
  if (++h.n > perMinute) return json({ error: "Rate limit: try again in a minute." }, 429, { "retry-after": String(Math.ceil((h.reset - now) / 1000)) });
  return null;
}

export function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body, (_, v) => (typeof v === "bigint" ? v.toString() : v)), {
    status,
    headers: { "content-type": "application/json", "access-control-allow-origin": "*", "access-control-allow-headers": "content-type", ...headers },
  });
}

export const preflight = () => new Response(null, { status: 204, headers: { "access-control-allow-origin": "*", "access-control-allow-methods": "GET, POST, OPTIONS", "access-control-allow-headers": "content-type" } });
