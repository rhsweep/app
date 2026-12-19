"use client";
import { useEffect, useState } from "react";
import type { Network } from "@/lib/networkStats";
import { LP_LOGO } from "@/lib/logos";
import { UnclaimedTrend } from "./UnclaimedTrend";

const money = (n: number) => n >= 1e6 ? `$${(n / 1e6).toFixed(2)}M` : n >= 1e3 ? `$${(n / 1e3).toFixed(n >= 1e5 ? 0 : 1)}K` : `$${Math.round(n).toLocaleString("en-US")}`;
const ago = (iso: string) => { const m = Math.max(1, Math.round((Date.now() - Date.parse(iso)) / 60000)); return m < 60 ? `${m} min ago` : `${Math.round(m / 60)} h ago`; };
const Logo = ({ slug, name }: { slug: string; name: string }) => (LP_LOGO[slug] ? <img src={LP_LOGO[slug]} alt="" /> : <span className="ph">{name[0]}</span>);

/** Everything waiting across Robinhood Chain launchpads: the total, each launchpad, and the launches with the most waiting. */
export function UnclaimedBoard() {
  const [net, setNet] = useState<Network | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    fetch("/api/network").then((r) => (r.ok ? r.json() : null)).then((d) => (d?.sources ? setNet(d) : setFailed(true))).catch(() => setFailed(true));
  }, []);
  if (failed) return <p className="note" style={{ textAlign: "center" }}>The live totals could not be read right now. Try again in a minute.</p>;
  if (!net) return <div className="lplive loading"><span className="sk" /><span className="sk short" /><span className="sk" /></div>;
  const pads = new Set(net.sources.map((s) => s.slug)).size;
  const top = net.sources.flatMap((s) => (s.top ?? []).map((t) => ({ ...t, slug: s.slug, pad: s.name })))
    .sort((a, b) => b.usd - a.usd).filter((t, i, a) => a.findIndex((x) => x.token === t.token) === i).slice(0, 15);
  return (
    <div className="unclaimed">
      <div className="uc-hero">
        <b>{money(net.usd)}</b>
        <span>in creator fees waiting across every Robinhood Chain launchpad, not yet collected</span>
        <small>Updated {ago(net.at)} · read from the launchpads&apos; own contracts</small>
      </div>

      {net.history && net.history.length > 0 && <UnclaimedTrend points={net.history} />}

      <h2 className="sec-title" style={{ marginTop: 8 }}>By launchpad</h2>
      <div className="netlist" style={{ marginTop: 0 }}>
        {net.sources.map((s) => (
          <a key={s.name + s.note} className="netrow" href={`/claim/${s.slug}`}>
            <Logo slug={s.slug} name={s.name} />
            <span className="nm"><b>{s.name}</b><small>{s.note}</small></span>
            <span className="amt mono">{money(s.usd)}</span>
            <i style={{ width: `${Math.max(2, (s.usd / net.sources[0].usd) * 100)}%` }} />
          </a>
        ))}
      </div>

      {top.length > 0 && <>
        <h2 className="sec-title" style={{ marginTop: 28 }}>Launches with the most waiting</h2>
        <ol className="uc-top">
          {top.map((t, i) => (
            <li key={t.token}>
              <span className="n mono">{i + 1}</span>
              <Logo slug={t.slug} name={t.pad} />
              <span className="nm"><a href={`/unclaimed/${t.token.toLowerCase()}`}>{t.symbol || `${t.token.slice(0, 6)}…${t.token.slice(-4)}`}</a><small>{t.pad}</small></span>
              <b className="mono">{money(t.usd)}</b>
            </li>
          ))}
        </ol>
        <p className="note" style={{ textAlign: "center" }}>Tokens only, never wallets. Tap a launch to share it. Launched one of these? Scan the creator wallet to see your share and claim it.</p>
      </>}

      {net.inPositions.length > 0 && <p className="note" style={{ textAlign: "center", lineHeight: 1.6 }}>
        Not in this total: fees still inside locked LP positions on {net.inPositions.join(", ")}. A wallet scan finds those too.
      </p>}
    </div>
  );
}
