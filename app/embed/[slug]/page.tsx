import { LP_LOGO } from "@/lib/logos";
import { compact, embedFigure } from "@/lib/embedData";

export const revalidate = 600;
export const metadata = { robots: { index: false } };
const BASE = process.env.NEXT_PUBLIC_SITE_URL || "https://rhsweep.vercel.app";

/** Embeddable card: what is waiting on one launchpad (or all), linking creators to check their wallet. */
export default async function Embed({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ theme?: string }> }) {
  const slug = (await params).slug;
  const light = (await searchParams).theme === "light";
  const f = await embedFigure(slug).catch(() => null);
  const href = `${BASE}${slug === "all" ? "/unclaimed" : `/claim/${slug}`}?ref=embed`;
  const logo = slug !== "all" ? LP_LOGO[slug] : undefined;
  return (
    <a className={`emb ${light ? "light" : ""}`} href={href} target="_blank" rel="noopener">
      <style>{`html,body{margin:0;background:transparent!important}`}</style>
      <span className="emb-top">
        {logo ? <img src={logo} alt="" /> : <svg width="22" height="22" viewBox="0 0 28 28" fill="none"><circle cx="14" cy="14" r="13" stroke="currentColor" strokeWidth="1.5" /><circle cx="17" cy="14" r="4.6" fill="currentColor" /><circle cx="10.3" cy="14" r="1.6" fill="currentColor" /></svg>}
        <span>Creator fees waiting{f ? ` on ${f.name}` : ""}</span>
      </span>
      <b>{f ? compact(f.usd) : "Check yours"}</b>
      <span className="emb-foot"><span>Launched a token? Check your wallet</span><i>→</i></span>
      <small>RH Sweep</small>
    </a>
  );
}
