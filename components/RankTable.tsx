"use client";
import { useMemo, useState } from "react";
import type { Rank } from "@/lib/sweepStats";
import { short } from "@/lib/format";
import { I } from "./Icons";

const eth = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: n < 1 ? 4 : 2 });

export function RankTable({ ranks }: { ranks: Rank[] }) {
  const [q, setQ] = useState("");
  const rows = useMemo(() => ranks.map((r, i) => ({ ...r, rank: i + 1 })).filter((r) => !q || r.wallet.includes(q.trim().toLowerCase())), [ranks, q]);
  return (
    <>
      <div className="toolbar">
        <div style={{ position: "relative", flex: 1 }}>
          <span style={{ position: "absolute", left: 13, top: 13, color: "var(--soft)" }}><I.search size={18} /></span>
          <input className="field mono" style={{ paddingLeft: 40, fontSize: 14 }} placeholder="Search by wallet address…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search by wallet address" />
        </div>
      </div>
      <div className="panel-box" style={{ padding: 0, overflow: "hidden" }}>
        {ranks.length === 0 ? (
          <div className="empty"><b>No sweeps yet</b><span>The board fills in as wallets collect with RH Sweep. The first sweep takes the top spot.</span><a className="outline" href="/" style={{ marginTop: 6 }}>Sweep a wallet</a></div>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table className="table">
              <thead><tr><th>Rank</th><th>Wallet</th><th className="num">Recovered</th></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.wallet} className={r.rank <= 3 ? "top" : ""}>
                    <td><span className={`medal ${r.rank <= 3 ? `g${r.rank}` : ""}`}>{r.rank}</span></td>
                    <td><a href={`/scan/${r.wallet}`}>{short(r.wallet)}</a></td>
                    <td className="num">{eth(r.eth)} ETH</td>
                  </tr>
                ))}
                {rows.length === 0 && <tr><td colSpan={3} style={{ textAlign: "center", color: "var(--muted)" }}>No wallet matches that search.</td></tr>}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}
