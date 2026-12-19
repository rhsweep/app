import { json, limited, preflight } from "@/lib/api";
import { cachedNetwork, launchRows } from "@/lib/networkCached";

export const runtime = "nodejs";
export const OPTIONS = preflight;

const BASE = process.env.NEXT_PUBLIC_SITE_URL || "https://rhsweep.vercel.app";

/**
 * GET /api/v1/unclaimed → creator fees waiting on Robinhood Chain launchpads: the total, each source, the launches
 * with the most waiting and the daily history. Read from the last saved computation (refreshed about every 20 minutes).
 * Optional ?limit=1..50 for the launch list (default 15).
 */
export async function GET(req: Request) {
  const block = limited(req, 60);
  if (block) return block;
  const net = await cachedNetwork();
  if (!net) return json({ error: "Totals are being computed, retry in a few minutes" }, 503, { "retry-after": "120" });
  const limit = Math.max(1, Math.min(50, Number(new URL(req.url).searchParams.get("limit")) || 15));
  return json({
    usd: Math.round(net.usd),
    updatedAt: net.at,
    launchpads: new Set(net.sources.map((s) => s.slug)).size,
    sources: net.sources.map((s) => ({ launchpad: s.slug, name: s.name, kind: s.note, usd: Math.round(s.usd) })),
    launches: launchRows(net, limit).map((r) => ({ rank: r.rank, token: r.token, symbol: r.symbol ?? null, launchpad: r.slug, usd: r.usd, url: `${BASE}/unclaimed/${r.token}` })),
    history: net.history ?? [],
    notCounted: net.inPositions,
    source: `${BASE}/unclaimed`,
  }, 200, { "cache-control": "public, s-maxage=300, stale-while-revalidate=3600" });
}
