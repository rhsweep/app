import { compact, embedFigure } from "@/lib/embedData";

export const runtime = "nodejs";

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const width = (s: string) => Math.round(s.length * 6.6 + 20);

/** Badge for READMEs and sites: "unclaimed fees | $437K" for one launchpad (or all). */
export async function GET(_: Request, { params }: { params: Promise<{ slug: string }> }) {
  const f = await embedFigure((await params).slug).catch(() => null);
  const left = "unclaimed fees", right = f ? compact(f.usd) : "check yours";
  const lw = width(left), rw = width(right), w = lw + rw;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="22" role="img" aria-label="${esc(left)}: ${esc(right)}">
<rect width="${w}" height="22" rx="6" fill="#171826"/><rect x="${lw}" width="${rw}" height="22" rx="6" fill="#5b6bf0"/><rect x="${lw}" width="8" height="22" fill="#5b6bf0"/>
<g font-family="Verdana,DejaVu Sans,sans-serif" font-size="11" fill="#fff"><text x="10" y="15" fill="#c9c8d6">${esc(left)}</text><text x="${lw + 10}" y="15">${esc(right)}</text></g></svg>`;
  return new Response(svg, { headers: { "content-type": "image/svg+xml", "cache-control": "public, s-maxage=600, stale-while-revalidate=86400", "access-control-allow-origin": "*" } });
}
