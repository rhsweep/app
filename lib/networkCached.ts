// The launchpad totals as last saved by /api/network (computing them takes minutes), for pages and share images.
import type { Network, Top } from "./networkStats";

export const NETWORK_KEY = "network:v1";
export async function networkStore() {
  try { const { getCache } = await import("@vercel/functions"); return getCache({ namespace: "rhsweep-network" }); } catch { return null; }
}

export async function cachedNetwork(): Promise<Network | null> {
  try { const d = (await (await networkStore())?.get(NETWORK_KEY)) as Network | undefined; return d?.sources ? d : null; } catch { return null; }
}

export type LaunchRow = Top & { slug: string; pad: string; rank: number };
/** Every launch in the top lists, merged across sources and ranked. */
export function launchRows(net: Network, n = 15): LaunchRow[] {
  return net.sources.flatMap((s) => (s.top ?? []).map((t) => ({ ...t, token: t.token.toLowerCase(), slug: s.slug, pad: s.name })))
    .sort((a, b) => b.usd - a.usd).filter((t, i, a) => a.findIndex((x) => x.token === t.token) === i).slice(0, n)
    .map((t, i) => ({ ...t, rank: i + 1 }));
}
