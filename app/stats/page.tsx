import { Footer, Nav, PageTitle } from "@/components/Chrome";
import { ScanBox } from "@/components/ScanBox";
import { NetworkPanel } from "@/components/NetworkPanel";
import { compactUsd, escrowStats } from "@/lib/stats";
import { sweepStats } from "@/lib/sweepStats";

export const revalidate = 600;
export const metadata = { title: "RH Sweep stats — money recovered on Robinhood Chain", description: "Live numbers: value recovered with RH Sweep, wallets cleaned, and what still sits unclaimed in the Pons fee escrows." };

const ago = (t: number) => {
  const s = Math.max(0, Math.floor(Date.now() / 1000) - t);
  return s < 3600 ? `${Math.max(1, Math.floor(s / 60))}m ago` : s < 86400 ? `${Math.floor(s / 3600)}h ago` : `${Math.floor(s / 86400)}d ago`;
};

export default async function Stats() {
  const [s, e] = await Promise.all([sweepStats().catch(() => null), escrowStats().catch(() => null)]);
  const cards = s?.live && s.batches > 0
    ? [[compactUsd(s.recoveredUsd), "recovered with RH Sweep"], [s.wallets.toLocaleString("en-US"), "wallets cleaned"], [s.batches.toLocaleString("en-US"), "claims and sweeps"], [s.tokensSold.toLocaleString("en-US"), "dust tokens sold to ETH"]]
    : [["All", "Robinhood Chain launchpads"], ["~6s", "to scan any wallet"], ["0.5%", "fee, only on what you collect"], ["0", "keys or deposits needed"]];
  return (
    <div className="wrap app">
      <Nav />
      <PageTitle title="Stats" back="/" />
      <section style={{ padding: "36px 0 30px", display: "flex", flexDirection: "column", gap: 12 }}>
        <p className="lead" style={{ textAlign: "center", margin: "0 auto", color: "var(--ink-2)" }}>Money that came back to its owners.</p>
      </section>
      <section className="grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", paddingBottom: 30 }}>
        {cards.map(([v, l]) => (
          <div key={l} className="card" style={{ minHeight: 140 }}>
            <b style={{ fontSize: 44, letterSpacing: "-0.04em", paddingTop: 0 }}>{v}</b>
            <p>{l}</p>
          </div>
        ))}
      </section>
      {s?.live && s.recent.length > 0 && (
        <section className="panel"><div className="panel-in"><div className="panel-list">
          <div className="panel-head"><span>Latest</span><span className="mono">{s.recent.length}</span></div>
          {s.recent.map((r, i) => (
            <div key={i} className="row"><div className="t"><b>{r.kind === "claim" ? "Fees claimed" : "Dust swept to ETH"}</b><span>{ago(r.at)}</span></div><span className="v">{compactUsd(r.usd)}</span></div>
          ))}
        </div></div></section>
      )}
      <section className="sec" style={{ paddingTop: 24 }}>
        <h2 className="sec-title">Still waiting to be claimed</h2>
        <NetworkPanel ponsUsd={e?.usd} />
        <p className="note" style={{ textAlign: "center", marginTop: 14 }}><a href="/unclaimed">See the launches with the most waiting →</a></p>
      </section>
      <Footer />
    </div>
  );
}
