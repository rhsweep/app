import { cachedNetwork } from "@/lib/networkCached";
import { compactUsd, ogCard, OG_SIZE } from "@/lib/og/card";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const size = OG_SIZE;
export const contentType = "image/png";

const within = <T,>(p: Promise<T>, ms: number) => Promise.race([p, new Promise<null>((r) => setTimeout(() => r(null), ms))]);

export default async function Image() {
  const net = await within(cachedNetwork(), 5_000);
  const pads = net ? new Set(net.sources.map((s) => s.slug)).size : 0;
  return ogCard(net && net.usd >= 1000
    ? { eyebrow: "Unclaimed on Robinhood Chain", big: compactUsd(net.usd), line: `Creator fees waiting across Robinhood Chain launchpads. Is any of it yours?` }
    : { eyebrow: "Unclaimed on Robinhood Chain", big: "Creator fees nobody collected", bigSize: 72, line: "Live, across every Robinhood Chain launchpad. Is any of it yours?" });
}
