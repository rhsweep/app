"use client";
import { useEffect, useState } from "react";

type Tok = { address: string; symbol: string; name: string };
let shared: Promise<Tok | null> | null = null;
const load = () => (shared ??= fetch("/api/token").then((r) => r.json()).then((d) => d.token ?? null).catch(() => { shared = null; return null; }));

/** $RHSWEEP contract address with a copy button; renders nothing until the token exists onchain. */
export function TokenCA({ className = "" }: { className?: string }) {
  const [t, setT] = useState<Tok | null>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => { let live = true; load().then((v) => live && setT(v)); return () => { live = false; }; }, []);
  if (!t) return null;
  const short = `${t.address.slice(0, 6)}…${t.address.slice(-4)}`;
  const copy = async () => {
    try { await navigator.clipboard.writeText(t.address); } catch {
      const a = document.createElement("textarea"); a.value = t.address; document.body.appendChild(a); a.select(); document.execCommand("copy"); a.remove();
    }
    setCopied(true); setTimeout(() => setCopied(false), 1600);
  };
  return (
    <button type="button" className={`token-ca ${className}`} onClick={copy} title={`Copy ${t.address}`} aria-label={`Copy $${t.symbol} contract address ${t.address}`}>
      <img src="/rhsweep-token.png" alt="" width={22} height={22} />
      <b>${t.symbol}</b>
      <span className="addr">CA <span className="full">{t.address}</span><span className="short">{short}</span></span>
      <span className="cp">{copied ? "Copied" : (
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden><rect x="8" y="8" width="12" height="12" rx="2.5" stroke="currentColor" strokeWidth="1.8" /><path d="M16 8V6.5A2.5 2.5 0 0 0 13.5 4h-7A2.5 2.5 0 0 0 4 6.5v7A2.5 2.5 0 0 0 6.5 16H8" stroke="currentColor" strokeWidth="1.8" /></svg>
      )}</span>
    </button>
  );
}
