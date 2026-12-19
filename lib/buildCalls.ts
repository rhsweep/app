// The ordered calls for collecting a wallet's findings: the same list the API returns and the health check simulates.
import type { Address } from "viem";
import { callsForAll, claimFee, dustCalls, type Call } from "./actions";
import { SWEEP_ROUTER } from "./chain";
import { buildRoutes, minTotal } from "./scanner/routes";
import type { Kind, Report } from "./scanner/types";

export const COLLECT_KINDS: Kind[] = ["pons_fees", "launchpad_fees", "pons_unswept", "uniswap_fees", "weth", "dust"];

export async function buildCalls(report: Report, owner: Address, kinds: Kind[] = COLLECT_KINDS) {
  const picked = report.findings.filter((f) => kinds.includes(f.kind)
    && (f.kind !== "pons_unswept" || (f.data as any)?.curves || (f.data as any)?.sweeps)
    && (f.kind !== "approval" || f.status === "review"));
  const calls: Call[] = callsForAll(picked, owner);
  const dust = picked.find((f) => f.kind === "dust");
  let swept: { token: string; via: string; quoteEth: unknown }[] | null = null;
  if (dust && SWEEP_ROUTER) {
    const routes = await buildRoutes(SWEEP_ROUTER as Address, owner, dust.amounts.map((a) => ({ token: a.token, amount: BigInt(a.raw) })));
    const ok = routes.filter((r) => r.step);
    if (ok.length) calls.push(...dustCalls({ steps: ok.map((r) => r.step), minTotalOut: minTotal(ok).toString() }));
    swept = routes.map((r) => ({ token: r.token, via: r.via, quoteEth: r.quoteEth }));
  }
  const fee = claimFee(report, picked);
  if (fee.call) calls.push(fee.call);
  return { picked, calls, swept, fee };
}
