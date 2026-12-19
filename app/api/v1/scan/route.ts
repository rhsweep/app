import { isAddress } from "viem";
import { json, limited, preflight } from "@/lib/api";
import { scan } from "@/lib/scanner/scan";

export const runtime = "nodejs";
export const maxDuration = 300;
export const OPTIONS = preflight;

/** GET /api/v1/scan?address=0x… → full read-only report. */
export async function GET(req: Request) {
  const block = limited(req, 20);
  if (block) return block;
  const address = new URL(req.url).searchParams.get("address") || "";
  if (!isAddress(address)) return json({ error: "address must be a 0x address" }, 400);
  if (new URL(req.url).searchParams.get("stream") === "1") {
    // newline-delimited JSON: a partial report each time a part of the scan finishes, the full one last
    const enc = new TextEncoder();
    const line = (x: unknown) => enc.encode(JSON.stringify(x, (_, v) => (typeof v === "bigint" ? v.toString() : v)) + "\n");
    return new Response(new ReadableStream({
      async start(c) {
        try { c.enqueue(line(await scan(address, (r) => c.enqueue(line(r))))); }
        catch { c.enqueue(line({ error: "Scan failed, retry in a minute" })); }
        c.close();
      },
    }), { headers: { "content-type": "application/x-ndjson", "cache-control": "no-store", "access-control-allow-origin": "*" } });
  }
  try { return json(await scan(address), 200, { "cache-control": "s-maxage=60" }); }
  catch { return json({ error: "Scan failed, retry in a minute" }, 502); }
}
