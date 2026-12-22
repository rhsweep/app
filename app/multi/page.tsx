"use client";
import { useState } from "react";
import { isAddress } from "viem";
import { Footer, Nav, PageTitle } from "@/components/Chrome";
import { short } from "@/lib/format";
import type { Report } from "@/lib/scanner/types";

const MAX = 25;
type Row = { address: string; state: "queued" | "scanning" | "done" | "error"; report?: Report };
const usd = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 2 });

/** Scan many wallets at once and see where the money is. Each wallet is collected from its own page. */
export default function Multi() {
  const [text, setText] = useState("");
  const [rows, setRows] = useState<Row[]>([]);
  const [running, setRunning] = useState(false);

  const list = [...new Set(text.split(/[\s,;]+/).map((s) => s.trim()).filter((s) => isAddress(s)).map((s) => s.toLowerCase()))].slice(0, MAX);

  async function run() {
    setRunning(true);
    const init: Row[] = list.map((address) => ({ address, state: "queued" }));
    setRows(init);
    let next = 0;
    const worker = async () => {
      while (next < init.length) {
        const i = next++;
        setRows((r) => r.map((x, j) => (j === i ? { ...x, state: "scanning" } : x)));
        try {
          const res = await fetch(`/api/scan?address=${init[i].address}`);
          const report = await res.json();
          if (!res.ok) throw new Error();
          setRows((r) => r.map((x, j) => (j === i ? { ...x, state: "done", report } : x)));
        } catch { setRows((r) => r.map((x, j) => (j === i ? { ...x, state: "error" } : x))); }
      }
    };
    await Promise.all([worker(), worker()]);
    setRunning(false);
  }

  const done = rows.filter((r) => r.report);
  const total = done.reduce((s, r) => s + r.report!.totals.claimableUsd + r.report!.totals.sweepableUsd, 0);
  return (
    <div className="wrap app">
      <Nav />
      <PageTitle title="Multi-wallet" back="/tools" />
      <section style={{ padding: "36px 0 24px", display: "flex", flexDirection: "column", gap: 16, maxWidth: 760 }}>
        <p className="lead" style={{ textAlign: "center", margin: "0 auto", color: "var(--ink-2)" }}>Scan many wallets</p>
        <p style={{ margin: 0, color: "var(--muted)", lineHeight: 1.6 }}>Paste up to {MAX} addresses. Each one is scanned read-only; open a wallet to collect with it connected.</p>
        <textarea style={{ border: "1px solid var(--line)", borderRadius: 10, padding: 14, fontFamily: "var(--mono)", fontSize: 14, minHeight: 150 }} placeholder={"0x…\n0x…"} value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} />
        <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
          <button className="pill green" disabled={!list.length || running} onClick={run}>{running ? "Scanning…" : `Scan ${list.length || ""} wallet${list.length === 1 ? "" : "s"}`}</button>
          <span className="note">{list.length} valid address{list.length === 1 ? "" : "es"}</span>
        </div>
      </section>
      {rows.length > 0 && (
        <section className="panel">
          <div className="panel-in">
            <div className="panel-list">
              <div className="panel-head"><span>{done.length} of {rows.length} scanned</span><span className="mono">total {usd(total)}</span></div>
              {rows.map((r) => {
                const t = r.report?.totals;
                return (
                  <a key={r.address} href={`/scan/${r.address}`} className="row">
                    <div className="t"><b className="mono" style={{ fontWeight: 500 }}>{short(r.address)}</b>
                      <span>{r.state === "done" ? `${r.report!.findings.length} items${t!.estimateUsd ? ` · ${usd(t!.estimateUsd)} not swept yet` : ""}` : r.state === "error" ? "Scan failed, open to retry" : r.state === "scanning" ? "Scanning…" : "Queued"}</span></div>
                    <span className="v">{t ? usd(t.claimableUsd + t.sweepableUsd) : "—"}</span>
                    <span className={`tag ${t && t.claimableUsd + t.sweepableUsd > 0 ? "" : "grey"}`}>Open</span>
                  </a>
                );
              })}
            </div>
          </div>
        </section>
      )}
      <Footer />
    </div>
  );
}
