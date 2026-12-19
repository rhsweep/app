import { waitUntil } from "@vercel/functions";
import { json } from "@/lib/api";
import { networkStats, type Network } from "@/lib/networkStats";


export const runtime = "nodejs";
export const maxDuration = 300;

import { NETWORK_KEY as KEY, networkStore as store } from "@/lib/networkCached";
const FRESH_MS = 20 * 60_000;
const HEADERS = { "cache-control": "public, s-maxage=1800, stale-while-revalidate=86400" };


type Point = { d: string; usd: number };
type Saved = Network & { history?: Point[] };
const HISTORY = "unclaimed/history.json";

/** One point per UTC day (the day's latest total), kept in Vercel Blob so it outlives caches and deployments. */
async function recordDay(usd: number): Promise<Point[]> {
  if (!process.env.BLOB_READ_WRITE_TOKEN && !process.env.BLOB_STORE_ID) return [];
  const { get, put } = await import("@vercel/blob");
  let hist: Point[] = [];
  const r = await get(HISTORY, { access: "private", useCache: false }).catch(() => null);
  if (r && r.statusCode === 200 && r.stream) hist = JSON.parse(await new Response(r.stream).text());
  const d = new Date().toISOString().slice(0, 10);
  hist = [...hist.filter((p) => p.d !== d), { d, usd: Math.round(usd) }].sort((a, b) => a.d.localeCompare(b.d)).slice(-365);
  await put(HISTORY, JSON.stringify(hist), { access: "private", addRandomSuffix: false, allowOverwrite: true, contentType: "application/json" });
  return hist;
}

let busy: Promise<Saved> | null = null;
function compute(): Promise<Saved> {
  busy ??= networkStats().then(async (n) => {
    // a run that missed the biggest source would dent the line: keep it off the history
    const history = n.missed.includes("Pons") ? undefined : await recordDay(n.usd).catch((e) => { console.log(`history: ${String(e).slice(0, 120)}`); return undefined; });
    const prev = history ? null : ((await (await store())?.get(KEY).catch(() => null)) as Saved | null);
    const saved: Saved = { ...n, history: history ?? prev?.history };
    try { await (await store())?.set(KEY, saved, { ttl: 7 * 86400 }); } catch {}
    return saved;
  }).finally(() => { busy = null; });
  return busy;
}

// Unclaimed creator fees across launchpads. Reading every launch takes minutes, so the last
// result is kept in the shared cache and served right away; a stale copy is refreshed in the background.
export async function GET() {
  let saved: Saved | null = null;
  try { saved = ((await (await store())?.get(KEY)) as Saved | undefined) ?? null; } catch {}
  if (saved?.sources) {
    if (Date.now() - Date.parse(saved.at) > FRESH_MS) waitUntil(compute().catch(() => {}));
    return json(saved, 200, HEADERS);
  }
  try { return json(await compute(), 200, HEADERS); }
  catch { return json({ error: "Could not read launchpad totals right now." }, 502); }
}
