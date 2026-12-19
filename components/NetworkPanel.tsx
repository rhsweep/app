"use client";
import { useEffect, useState } from "react";
import type { Network } from "@/lib/networkStats";
import { LP_LOGO } from "@/lib/logos";

const short = (n: number) => n >= 1e6 ? `$${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)}M` : n >= 1e3 ? `$${Math.round(n / 1e3)}K` : `$${Math.round(n)}`;
const money = (n: number) => n >= 1e6 ? `$${(n / 1e6).toFixed(2)}M` : n >= 1e3 ? `$${(n / 1e3).toFixed(n >= 1e5 ? 0 : 1)}K` : `$${Math.round(n)}`;

/** Unclaimed creator fees across launchpads, with a per-launchpad breakdown. Shows the Pons figure until the full total loads. */
export function NetworkPanel({ ponsUsd }: { ponsUsd?: number }) {
  const [net, setNet] = useState<Network | null>(null);
  useEffect(() => { fetch("/api/network").then((r) => (r.ok ? r.json() : null)).then((d) => d?.sources && setNet(d)).catch(() => {}); }, []);
  const total = net?.usd ?? ponsUsd;
  return (
    <div className="panel-box" style={{ display: "flex", flexDirection: "column", gap: 14, padding: "28px 18px" }}>
      <div style={{ textAlign: "center", display: "flex", flexDirection: "column", alignItems: "center", gap: 10 }}>
        <span className="huge" style={{ color: "var(--lime)" }}>{total ? short(total) : "—"}</span>
        <p style={{ maxWidth: 480 }}>{net ? `in unclaimed creator fees across ${new Set(net.sources.map((s) => s.name)).size} Robinhood Chain launchpads, sitting in escrows, fee contracts and locked LP positions right now.` : "in unclaimed creator fees in the Pons fee escrows. Adding the other launchpads…"}</p>
      </div>
      {net && (
        <div className="netlist">
          {net.sources.map((s) => (
            <div key={s.name + s.note} className="netrow">
              {LP_LOGO[s.slug] ? <img src={LP_LOGO[s.slug]} alt="" /> : <span className="ph">{s.name[0]}</span>}
              <span className="nm"><b>{s.name}</b><small>{s.note}</small></span>
              <span className="amt mono">{money(s.usd)}</span>
              <i style={{ width: `${Math.max(2, (s.usd / net.sources[0].usd) * 100)}%` }} />
            </div>
          ))}
        </div>
      )}
      {net && net.inPositions.length > 0 && <p className="note" style={{ textAlign: "center", lineHeight: 1.6, margin: 0 }}>Not in this total: fees still inside locked LP positions on {net.inPositions.join(", ")}. The scan finds all of them for your wallet.</p>}
    </div>
  );
}
