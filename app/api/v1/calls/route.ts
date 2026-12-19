import { getAddress, isAddress, type Address } from "viem";
import { callsForAll, claimFee, dustCalls, type Call } from "@/lib/actions";
import { json, limited, preflight } from "@/lib/api";
import { SWEEP_ROUTER } from "@/lib/chain";
import { buildRoutes, minTotal } from "@/lib/scanner/routes";
import { scan } from "@/lib/scanner/scan";
import type { Kind } from "@/lib/scanner/types";

export const runtime = "nodejs";
export const maxDuration = 300;
export const OPTIONS = preflight;

const ALLOWED: Kind[] = ["pons_fees", "launchpad_fees", "pons_unswept", "uniswap_fees", "weth", "dust", "approval", "junk", "nft"];
const DEFAULT: Kind[] = ["pons_fees", "launchpad_fees", "pons_unswept", "uniswap_fees", "weth", "dust"];

/**
 * GET /api/v1/calls?address=0x…&kinds=pons_fees,uniswap_fees
 * → ordered calls ({ to, data, value }) on Robinhood Chain for the wallet to sign and send
 *   (EIP-5792 wallet_sendCalls, or one transaction per call in this order).
 */
export async function GET(req: Request) {
  const block = limited(req, 20);
  if (block) return block;
  const url = new URL(req.url);
  const address = url.searchParams.get("address") || "";
  if (!isAddress(address)) return json({ error: "address must be a 0x address" }, 400);
  const kinds = (url.searchParams.get("kinds")?.split(",").filter((k) => ALLOWED.includes(k as Kind)) as Kind[] | undefined) ?? DEFAULT;
  try {
    const owner = getAddress(address) as Address;
    const report = await scan(owner);
    const picked = report.findings.filter((f) => kinds.includes(f.kind) && (f.kind !== "pons_unswept" || (f.data as any)?.curves || (f.data as any)?.sweeps) && (f.kind !== "approval" || f.status === "review"));
    const calls: Call[] = callsForAll(picked, owner);
    const dust = picked.find((f) => f.kind === "dust");
    let swept = null;
    if (dust && SWEEP_ROUTER) {
      const routes = await buildRoutes(SWEEP_ROUTER as Address, owner, dust.amounts.map((a) => ({ token: a.token, amount: BigInt(a.raw) })));
      const ok = routes.filter((r) => r.step);
      calls.push(...dustCalls({ steps: ok.map((r) => r.step), minTotalOut: minTotal(ok).toString() }));
      swept = routes.map((r) => ({ token: r.token, via: r.via, quoteEth: r.quoteEth }));
    }
    const fee = claimFee(report, picked);
    if (fee.call) calls.push(fee.call);
    return json({
      chainId: 4663, address: owner, kinds, block: report.block,
      items: picked.map((f) => ({ kind: f.kind, title: f.title, usd: f.usd, status: f.status })),
      feeEth: fee.eth, sweepRoutes: swept, calls,
      note: SWEEP_ROUTER ? undefined : "Dust sweeping and the claim fee start when the SweepRouter is live.",
    });
  } catch { return json({ error: "Failed to build calls, retry in a minute" }, 502); }
}
