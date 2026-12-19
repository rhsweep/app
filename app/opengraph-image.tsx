import { lockedLp, networkStats } from "@/lib/networkStats";
import { escrowStats } from "@/lib/stats";
import { compactUsd, ogCard, OG_SIZE } from "@/lib/og/card";

export const runtime = "nodejs";
export const revalidate = 3600;
export const size = OG_SIZE;
export const contentType = "image/png";
export const alt = "RH Sweep: money you left behind, found.";

const within = <T,>(p: Promise<T>, ms: number) => Promise.race([p, new Promise<null>((r) => setTimeout(() => r(null), ms))]);

export default async function Image() {
  // the network total when it is ready, otherwise the Pons escrows alone, otherwise no number
  // (fallback: Pons escrows plus the latest locked-LP snapshot, both quick)
  let usd = await within(networkStats().then((n) => n.usd).catch(() => null), 8_000);
  if (usd == null) {
    const pons = await within(escrowStats().then((s) => s.usd).catch(() => null), 6_000);
    const lp = Object.values(await lockedLp()).filter((v) => v.usd >= 100).reduce((t, v) => t + v.usd, 0);
    usd = pons == null ? null : pons + lp;
  }
  return ogCard(usd
    ? { eyebrow: "Unclaimed on Robinhood Chain right now", big: compactUsd(usd), line: "Money you left behind, found. Scan any wallet, collect it all in one go." }
    : { eyebrow: "The wallet cleaner for Robinhood Chain", big: "Money you left behind, found.", bigSize: 84, line: "Creator fees, LP fees, dust and stuck withdrawals, collected in one go." });
}
