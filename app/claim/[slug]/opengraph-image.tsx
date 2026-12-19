import { GUIDES, guide } from "@/lib/launchpadGuides";
import { LP_LOGO } from "@/lib/logos";
import { lockedLp, networkStats } from "@/lib/networkStats";
import { compactUsd, ogCard, OG_SIZE, publicImage } from "@/lib/og/card";

export const runtime = "nodejs";
export const revalidate = 3600;
export const size = OG_SIZE;
export const contentType = "image/png";
export function generateStaticParams() { return GUIDES.map((g) => ({ slug: g.slug })); }

const within = <T,>(p: Promise<T>, ms: number) => Promise.race([p, new Promise<null>((r) => setTimeout(() => r(null), ms))]);

export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
  const g = guide((await params).slug)!;
  const net = await within(networkStats().catch(() => null), 8_000);
  const usd = net
    ? net.sources.filter((s) => s.slug === g.slug).reduce((t, s) => t + s.usd, 0)
    : Object.values(await lockedLp()).filter((v) => v.slug === g.slug && v.usd >= 100).reduce((t, v) => t + v.usd, 0); // quick fallback
  const logo = await publicImage(LP_LOGO[g.slug]);
  return ogCard(usd >= 100
    ? { eyebrow: `Waiting on ${g.name}`, big: compactUsd(usd), line: `${g.name} creator fees nobody has collected yet. Check your wallet.`, logo }
    : { eyebrow: g.name, big: `Claim your ${g.name} creator fees`, bigSize: 72, line: "Check any wallet for free and collect in one go.", logo });
}
