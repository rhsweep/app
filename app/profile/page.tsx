"use client";
import { useEffect, useState } from "react";
import { useConnection } from "wagmi";
import { Footer, Nav, PageTitle } from "@/components/Chrome";
import { Connect } from "@/components/Connect";
import { Pin } from "@/components/Icons";
import { short } from "@/lib/format";

type P = { live: boolean; eth: number; usd: number; actions: number; history: { kind: "claim" | "sweep"; eth: number; usd: number; tx: string; at: number }[] };
const usd = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 2 });

export default function Profile() {
  const { address, isConnected } = useConnection();
  const [p, setP] = useState<P | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    if (!address) return;
    setP(null); setErr("");
    fetch(`/api/profile?address=${address}`).then(async (r) => { const d = await r.json(); if (!r.ok) throw new Error(d.error); setP(d); }).catch((e) => setErr(e.message));
  }, [address]);
  return (
    <div className="wrap app">
      <Nav />
      <PageTitle title="Profile" back="/" />
      {!isConnected ? (
        <div className="panel-box empty">
          <span>Connect your wallet to see your claims, sweeps and totals.</span>
          <div style={{ width: "min(320px, 100%)", marginTop: 4 }}><Connect label="Connect wallet" className="outline" /></div>
        </div>
      ) : (
        <>
          <p className="note" style={{ textAlign: "center", margin: "0 0 12px" }}>History for <span className="mono">{short(address!)}</span></p>
          <section className="statrow">
            <div className="statbox"><b>{p ? usd(p.usd) : "…"}</b><span>Recovered</span></div>
            <div className="statbox"><b>{p ? p.eth.toLocaleString("en-US", { maximumFractionDigits: 3 }) : "…"}</b><span>ETH paid out</span></div>
            <div className="statbox"><b>{p ? p.actions : "…"}</b><span>Actions</span></div>
          </section>
          <div className="panel-box" style={{ padding: "6px 18px" }}>
            {err && <div className="empty"><b>Couldn&apos;t load history.</b><span>{err}</span></div>}
            {p && p.history.length === 0 && (
              <div className="empty"><b>Nothing collected yet.</b><span>Scan this wallet to see what it left behind.</span><a className="outline" href={`/scan/${address}`} style={{ marginTop: 8 }}>Scan my wallet</a></div>
            )}
            {p?.history.map((h) => (
              <div key={h.tx + h.kind} className="row">
                <Pin name={h.kind === "claim" ? "coins" : "broom"} color={h.kind === "claim" ? "amber" : "lime"} size="sm" />
                <div className="t"><b>{h.kind === "claim" ? "Fees claimed" : "Dust swept to ETH"}</b><span>{h.at ? new Date(h.at * 1000).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" }) + " UTC" : ""}</span></div>
                <span className="v">{h.eth.toLocaleString("en-US", { maximumFractionDigits: 5 })} ETH</span>
                <a className="tag grey" href={`https://robinhoodchain.blockscout.com/tx/${h.tx}`} target="_blank" rel="noreferrer">View tx</a>
              </div>
            ))}
            {!p && !err && [0, 1, 2].map((i) => <div key={i} className="skeleton" />)}
          </div>
          {p && p.history.length > 0 && <div style={{ display: "flex", justifyContent: "center", paddingTop: 18 }}><a className="pill" href={`/scan/${address}`}>Scan my wallet again</a></div>}
        </>
      )}
      <Footer />
    </div>
  );
}
