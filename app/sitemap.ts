import type { MetadataRoute } from "next";
import { GUIDES } from "@/lib/launchpadGuides";
import { SCAN_TOOLS } from "@/lib/nav";

const BASE = process.env.NEXT_PUBLIC_SITE_URL || "https://rhsweep.vercel.app";

export default function sitemap(): MetadataRoute.Sitemap {
  const now = new Date();
  return [
    { url: `${BASE}/`, lastModified: now, priority: 1 },
    { url: `${BASE}/claim`, lastModified: now, priority: 0.9 },
    ...GUIDES.map((g) => ({ url: `${BASE}/claim/${g.slug}`, lastModified: now, priority: 0.8 })),
    { url: `${BASE}/tools`, lastModified: now, priority: 0.8 },
    ...SCAN_TOOLS.map((t) => ({ url: `${BASE}/tools/${t.slug}`, lastModified: now, priority: 0.7 })),
    ...["leaderboard", "multi", "send", "docs", "stats", "unclaimed", "docs/quickstart", "docs/launchpads", "docs/scan", "docs/calls", "docs/plan", "docs/unclaimed", "docs/limits", "docs/fees", "docs/widgets", "docs/changelog", "docs/status", "docs/terms", "docs/privacy"].map((p) => ({ url: `${BASE}/${p}`, lastModified: now, priority: 0.5 })),
  ];
}
