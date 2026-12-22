"use client";
import { useEffect, useState } from "react";
import { useConnection } from "wagmi";
import type { Network } from "@/lib/networkStats";
import { LP_LOGO } from "@/lib/logos";
import { Connect } from "./Connect";
import { ScanBox } from "./ScanBox";
import { TokenCA } from "./TokenCA";

/** Hero scan: paste any address, or connect and scan your own. */
export function HeroScan() {
  const { address, isConnected } = useConnection();
  return (
    <div className="scanwrap">
      <ScanBox button="Scan wallet" placeholder="Paste a wallet address" note="" />
      <div className="connect-row">
        {isConnected && address ? <a className="outline" href={`/scan/${address}`}>Scan my connected wallet</a> : <Connect label="Or connect your wallet" className="outline" />}
      </div>
      <div className="hero-ca"><TokenCA /></div>
    </div>
  );
}

const ITEMS: [string, string][] = [
  ["Creator fees", "Unclaimed fees from every Robinhood Chain launchpad, from Pons to Long.xyz. Every amount comes from a simulated claim, so what you see is what lands."],
  ["LP fees on Uniswap v3 and v4", "Fees from every position the wallet owns, collected without touching the liquidity."],
  ["Dust to ETH", "Small token balances sold on the best route across Uniswap and the Pons curve. Honeypots are skipped and returned."],
  ["Stuck bridge withdrawals", "Exits to Ethereum that were never finalized. RH Sweep builds the proof; you finish it in one click."],
  ["Risky approvals", "Unlimited allowances to unknown contracts, revoked in the same batch as your claims. Revokes are free."],
];
export function Accordion() {
  const [open, setOpen] = useState(0);
  return (
    <div className="acc">
      {ITEMS.map(([t, d], i) => (
        <button key={t} aria-expanded={open === i} onClick={() => setOpen(i)}>
          <b>{t}</b>{open === i && <p>{d}</p>}
        </button>
      ))}
    </div>
  );
}

const short = (n: number) => n >= 1e6 ? `$${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)}M` : n >= 1e3 ? `$${Math.round(n / 1e3)}K` : `$${Math.round(n)}`;
const money = (n: number) => n >= 1e6 ? `$${(n / 1e6).toFixed(2)}M` : n >= 1e3 ? `$${(n / 1e3).toFixed(n >= 1e5 ? 0 : 1)}K` : `$${Math.round(n)}`;

/** Live totals: the Pons figure renders on the server; the all-launchpad total loads after. */
export function LiveTotals({ ponsUsd }: { ponsUsd?: number }) {
  const [net, setNet] = useState<Network | null>(null);
  useEffect(() => { fetch("/api/network").then((r) => (r.ok ? r.json() : null)).then((d) => d?.sources && setNet(d)).catch(() => {}); }, []);
  const total = net?.usd ?? ponsUsd;
  return (
    <>
      <div className="st">
        <div><b>{total ? short(total) : "—"}</b><span>unclaimed right now</span></div>
        <div><b>All</b><span>Robinhood Chain launchpads</span></div>
        <div><b>~6s</b><span>to scan any wallet</span></div>
        <div><b>0.5%</b><span>only on what you collect</span></div>
      </div>
      {net && (
        <>
          <div className="netlist">
            {net.sources.map((s) => (
              <div key={s.name + s.note} className="netrow">
                {LP_LOGO[s.slug] ? <img src={LP_LOGO[s.slug]} alt="" /> : <span className="ph">{s.name[0]}</span>}
                <span className="nm"><b>{s.name}</b><small>{s.note}</small></span>
                <span className="amt">{money(s.usd)}</span>
                <i style={{ width: `${Math.max(2, (s.usd / net.sources[0].usd) * 100)}%` }} />
              </div>
            ))}
          </div>
          <p className="note" style={{ marginTop: 18, lineHeight: 1.6 }}>Waiting in escrows, fee contracts and locked LP positions across every Robinhood Chain launchpad.{net.inPositions.length ? ` Fees still inside locked LP positions on ${net.inPositions.join(", ")} are found per wallet when you scan.` : ""}</p>
        </>
      )}
    </>
  );
}
