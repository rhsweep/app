import { getAddress, isAddress } from "viem";
import { json, limited } from "@/lib/api";
import { scan } from "@/lib/scanner/scan";
import type { Finding, Report } from "@/lib/scanner/types";
import { shareReady, sign } from "@/lib/share";

export const runtime = "nodejs";
export const maxDuration = 300;

// Same counting as the scan page headline: ready claims plus dust.
const COUNTED = new Set(["pons_fees", "pons_unswept", "launchpad_fees", "uniswap_fees", "weth", "bridge", "dust"]);
function label(f: Finding): string {
  if (f.kind === "pons_fees" || f.kind === "pons_unswept") return "Pons";
  if (f.kind === "launchpad_fees") return f.title.replace(/ creator (fees|rewards).*$/i, "");
  if (f.kind === "uniswap_fees") return "Uniswap";
  if (f.kind === "weth") return "WETH";
  if (f.kind === "bridge") return "Bridge";
  return "Dust";
}

async function cachedReport(k: string): Promise<Report | null> {
  try {
    const { getCache } = await import("@vercel/functions");
    const hit: any = await getCache({ namespace: "rhsweep-scan" }).get(k);
    if (hit?.body && Date.now() - hit.at < 10 * 60_000) return JSON.parse(hit.body);
  } catch { /* no shared cache */ }
  return null;
}

/** POST { address } → a signed card for what the latest scan of that wallet found. The amount comes from the server's own scan. */
export async function POST(req: Request) {
  const block = limited(req, 10);
  if (block) return block;
  if (!shareReady) return json({ error: "Sharing is not set up yet." }, 503);
  const body = await req.json().catch(() => null);
  if (!body || !isAddress(body.address)) return json({ error: "Bad request" }, 400);
  const a = getAddress(body.address);
  const report = (await cachedReport(a.toLowerCase())) ?? (await scan(a).catch(() => null));
  if (!report) return json({ error: "Scan failed, try again" }, 502);
  const counted = report.findings.filter((f) => COUNTED.has(f.kind) && (f.kind === "dust" || f.status === "ready" || (f.kind === "pons_unswept" && ((f.data as any)?.curves || (f.data as any)?.sweeps))) && (f.usd ?? 0) > 0);
  const usd = Math.round((report.totals.claimableUsd + report.totals.sweepableUsd) * 100) / 100;
  if (usd < 1) return json({ error: "Nothing worth sharing in this wallet" }, 422);
  const by = new Map<string, number>();
  for (const f of counted) by.set(label(f), (by.get(label(f)) ?? 0) + (f.usd ?? 0));
  const s = [...by.entries()].sort((x, y) => y[1] - x[1]).slice(0, 4).map(([n]) => n);
  const token = sign({ a, usd, n: counted.length, t: Math.floor(Date.now() / 1000), k: "f", s });
  return json({ token, usd, url: `/s/${token}` });
}
