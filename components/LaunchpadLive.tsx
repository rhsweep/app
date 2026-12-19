"use client";
import { useEffect, useState } from "react";
import type { Network, Source } from "@/lib/networkStats";

const EXPLORER = "https://robinhoodchain.blockscout.com/token/";
const money = (n: number) => n >= 1e6 ? `$${(n / 1e6).toFixed(2)}M` : n >= 1e3 ? `$${(n / 1e3).toFixed(n >= 1e5 ? 0 : 1)}K` : `$${Math.round(n).toLocaleString("en-US")}`;

/** How much is waiting on this launchpad right now, and the launches with the most waiting (tokens only). */
export function LaunchpadLive({ slug, name }: { slug: string; name: string }) {
  const [rows, setRows] = useState<Source[] | null>(null);
  useEffect(() => {
    fetch("/api/network").then((r) => (r.ok ? r.json() : null)).then((d: Network | null) => d?.sources && setRows(d.sources.filter((s) => s.slug === slug))).catch(() => setRows([]));
  }, [slug]);
  if (rows === null) return <div className="lplive loading"><span className="sk" /><span className="sk short" /></div>;
  if (!rows.length) return null;
  const total = rows.reduce((t, s) => t + s.usd, 0);
  const top = rows.flatMap((s) => s.top ?? []).sort((a, b) => b.usd - a.usd).slice(0, 8);
  return (
    <section className="lplive">
      <div className="big"><b>{money(total)}</b><span>waiting on {name} right now, not yet collected</span></div>
      <div className="parts">
        {rows.map((s) => <div key={s.name + s.note}><span>{s.name} <small>{s.note}</small></span><b>{money(s.usd)}</b></div>)}
      </div>
      {top.length > 0 && <>
        <h3>Launches with the most waiting</h3>
        <ol className="toplist">
          {top.map((t, i) => (
            <li key={t.token}><span className="n">{i + 1}</span><a href={EXPLORER + t.token} target="_blank" rel="noreferrer">{t.symbol || `${t.token.slice(0, 6)}…${t.token.slice(-4)}`}</a><b>{money(t.usd)}</b></li>
          ))}
        </ol>
        <p className="note">Launched one of these? Paste the creator wallet below to see your share and claim it.</p>
      </>}
    </section>
  );
}
