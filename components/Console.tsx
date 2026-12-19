"use client";
import dynamic from "next/dynamic";
import { useState } from "react";
import { useConnection } from "wagmi";
import { Connect } from "./Connect";
import { I } from "./Icons";
import { ScanBox } from "./ScanBox";

const SweepScene = dynamic(() => import("./SweepScene").then((m) => m.SweepScene), { ssr: false });

/** The app card: SWEEP tab with the vault and the scan, INFO tab with the short explainer. */
export function Console({ unclaimed, only, verb = "Scan my wallet", label = "Unclaimed ETH", info }: { unclaimed?: string; only?: string; verb?: string; label?: string; info?: React.ReactNode }) {
  const [tab, setTab] = useState<"sweep" | "info">("sweep");
  const { address, isConnected } = useConnection();
  return (
    <div className="console">
      <div className="tabs" role="tablist" aria-label="Sweep">
        <button role="tab" aria-selected={tab === "sweep"} onClick={() => setTab("sweep")}>Sweep</button>
        <button role="tab" aria-selected={tab === "info"} onClick={() => setTab("info")}>Info</button>
      </div>
      {tab === "sweep" ? (
        <>
          <div className="vault">
            <SweepScene className="scene" />
            <div className="vault-label">
              <span>{label}</span>
              <b>??? ETH</b>
              {unclaimed && <small>{unclaimed} waiting across Robinhood Chain</small>}
            </div>
          </div>
          <div className="console-actions">
            {isConnected && address ? (
              <a className="cta" href={`/scan/${address}${only ? `?only=${only}` : ""}`}>{verb}</a>
            ) : (
              <Connect label="Connect wallet" className="cta" />
            )}
            <div className="or"><span>or paste any address</span></div>
            <ScanBox note="" only={only} />
            <p className="fine"><I.lock size={13} /> Read-only scan. Nothing is signed until you collect.</p>
          </div>
        </>
      ) : (
        <div className="how">
          {info ?? (
            <>
              <h3>How does it work?</h3>
              <p>Every wallet on Robinhood Chain collects money it never picks up: creator fees on launchpads, fees on Uniswap positions, small token balances, WETH, and withdrawals to Ethereum that were never finished. RH Sweep reads all of it in one scan and builds a single batch that pays you in ETH.</p>
              <b className="q">Is it safe?</b>
              <p>Yes. The scan only reads. When you collect, every claim goes from the source contract straight to your wallet, and you sign it yourself. Tokens that can&apos;t be sold come back to you.</p>
              <b className="q">What does it cost?</b>
              <p>Scanning is free. 0.5% of what you collect, shown before you sign. Revokes and burns are free.</p>
            </>
          )}
          <button className="pill ghost" onClick={() => setTab("sweep")} style={{ marginTop: 4 }}>Back to sweep</button>
        </div>
      )}
    </div>
  );
}
