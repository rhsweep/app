// Figures for the embeddable widget and badge: one launchpad (by guide slug) or "all".
import { guide } from "./launchpadGuides";
import { cachedNetwork } from "./networkCached";

export async function embedFigure(slug: string): Promise<{ usd: number; name: string; slug: string } | null> {
  const net = await cachedNetwork();
  if (!net) return null;
  if (slug === "all") return { usd: net.usd, name: "Robinhood Chain", slug };
  const rows = net.sources.filter((s) => s.slug === slug);
  if (!rows.length) return null;
  return { usd: rows.reduce((t, s) => t + s.usd, 0), name: guide(slug)?.name.replace(/ \(.*\)$/, "") ?? rows[0].name, slug };
}

export const compact = (n: number) => (n >= 1e6 ? `$${(n / 1e6).toFixed(2)}M` : n >= 1e3 ? `$${(n / 1e3).toFixed(n >= 1e5 ? 0 : 1)}K` : `$${Math.round(n)}`);
