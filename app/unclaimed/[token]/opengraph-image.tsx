import { LP_LOGO } from "@/lib/logos";
import { cachedNetwork, launchRows } from "@/lib/networkCached";
import { compactUsd, ogCard, OG_SIZE, publicImage } from "@/lib/og/card";

export const runtime = "nodejs";
export const revalidate = 1800;
export const size = OG_SIZE;
export const contentType = "image/png";

export default async function Image({ params }: { params: Promise<{ token: string }> }) {
  const token = (await params).token.toLowerCase();
  const net = await cachedNetwork();
  const r = net ? launchRows(net, 50).find((x) => x.token === token) : null;
  if (!r) return ogCard({ eyebrow: "Unclaimed on Robinhood Chain", big: "Creator fees nobody collected", bigSize: 72, line: "Is any of it yours?" });
  const name = r.symbol ? `$${r.symbol}` : "this launch";
  return ogCard({ eyebrow: `${r.pad} · #${r.rank} unclaimed`, big: compactUsd(r.usd), line: `Waiting for the ${name} creator. Not collected yet.`, logo: await publicImage(LP_LOGO[r.slug]) });
}
