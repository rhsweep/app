import { isAddress } from "viem";
import { limited } from "@/lib/api";
import { scan } from "@/lib/scanner/scan";

export const runtime = "nodejs";
export const maxDuration = 800;

const cache = new Map<string, { at: number; body: string }>();
// Finished reports are also shared across server instances for 10 minutes (Vercel Runtime Cache).
async function shared() {
  try { const { getCache } = await import("@vercel/functions"); return getCache({ namespace: "rhsweep-scan" }); } catch { return null; }
}
async function remember(k: string, body: string) {
  cache.set(k, { at: Date.now(), body });
  if (cache.size > 500) cache.delete(cache.keys().next().value!);
  const rc = await shared();
  if (rc) await rc.set(k, { at: Date.now(), body }, { ttl: 600, name: "" }).catch(() => {});
}

export async function GET(req: Request) {
  const block = limited(req, 20);
  if (block) return block;
  const address = new URL(req.url).searchParams.get("address") || "";
  if (!isAddress(address)) return Response.json({ error: "Not a valid address" }, { status: 400 });
  const k = address.toLowerCase();
  let hit = cache.get(k);
  if (!hit) { const rc = await shared(); hit = rc ? ((await rc.get(k).catch(() => null)) as any) ?? undefined : undefined; }
  const stream = new URL(req.url).searchParams.get("stream") === "1";
  const fresh = new URL(req.url).searchParams.get("fresh") === "1"; // after a collect, skip the cached copy
  if (hit && !fresh && Date.now() - hit.at < 10 * 60_000) return new Response(stream ? hit.body + "\n" : hit.body, { headers: { "content-type": stream ? "application/x-ndjson" : "application/json" } });
  if (stream) {
    // one JSON report per line: a partial one each time a part of the scan finishes, the full one last
    const enc = new TextEncoder();
    return new Response(new ReadableStream({
      async start(c) {
        try {
          const report = await scan(address, (r) => c.enqueue(enc.encode(JSON.stringify(r) + "\n")));
          const body = JSON.stringify(report);
          await remember(k, body);
          c.enqueue(enc.encode(body + "\n"));
        } catch {
          c.enqueue(enc.encode(JSON.stringify({ error: "Scan failed. Please try again in a minute." }) + "\n"));
        }
        c.close();
      },
    }), { headers: { "content-type": "application/x-ndjson", "cache-control": "no-store", "x-accel-buffering": "no" } });
  }
  try {
    const report = await scan(address);
    const body = JSON.stringify(report);
    await remember(k, body);
    return new Response(body, { headers: { "content-type": "application/json", "cache-control": "s-maxage=300" } });
  } catch (e: any) {
    return Response.json({ error: "Scan failed. Please try again in a minute." }, { status: 502 });
  }
}
