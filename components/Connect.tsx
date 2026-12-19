"use client";
import { useEffect, useRef, useState } from "react";
import { useConnect, useConnection, useConnectors, useDisconnect } from "wagmi";

import { short } from "@/lib/format";
export { short };

/** Connect / account button. The menu closes on a click anywhere outside it. */
export function Connect({ label = "Connect wallet", className = "pill" }: { label?: string; className?: string }) {
  const { address, isConnected } = useConnection();
  const connectors = useConnectors();
  const { mutate: connect, isPending } = useConnect();
  const { mutate: disconnect } = useDisconnect();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", esc); };
  }, [open]);

  // Hide an SDK connector when the same wallet is already installed in the browser, and the generic
  // "injected" entry when a named wallet announced itself.
  const ids = new Set(connectors.map((c) => c.id));
  const hasExt = (rdns: string) => ids.has(rdns);
  const list = connectors.filter((c) => {
    if (c.id === "injected")
      return typeof window !== "undefined" && !!(window as { ethereum?: unknown }).ethereum &&
        !connectors.some((x) => x.type === "injected" && x.id !== "injected");
    if (c.id === "metaMaskSDK") return !hasExt("io.metamask") && !hasExt("io.metamask.mobile");
    if (c.id === "coinbaseWalletSDK") return !hasExt("com.coinbase.wallet");
    return true;
  });
  const iconOf = (c: { id: string; icon?: string }) =>
    c.icon ?? (c.id === "metaMaskSDK" ? "/wallets/metamask.svg" : c.id === "coinbaseWalletSDK" ? "/wallets/coinbase.svg" : "/wallets/browser.svg");
  const nameOf = (c: { id: string; name: string }) =>
    c.id === "injected" ? "Browser wallet" : c.id === "metaMaskSDK" ? "MetaMask app" : c.id === "coinbaseWalletSDK" ? "Coinbase Wallet app" : c.name;

  return (
    <div className="menu-wrap" ref={ref}>
      <button className={className} onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        {isConnected ? short(address) : isPending ? "Connecting…" : label}
      </button>
      {open && (
        <div className="menu" role="menu">
          {isConnected ? (
            <>
              <a href={`/scan/${address}`} onClick={() => setOpen(false)}><button>Scan this wallet</button></a>
              <button onClick={() => { disconnect(); setOpen(false); }}>Disconnect</button>
            </>
          ) : list.length ? (
            list.map((c) => (
              <button key={c.uid} onClick={() => { connect({ connector: c }); setOpen(false); }}>
                {iconOf(c) ? <img src={iconOf(c)} alt="" /> : null}
                {nameOf(c)}
              </button>
            ))
          ) : (
            <button disabled>No wallet found</button>
          )}
          {!isConnected && <p style={{ margin: "6px 12px 4px", fontSize: 12, lineHeight: 1.5, color: "var(--soft)" }}>On a phone you can also open this page inside your wallet app&apos;s browser.</p>}
        </div>
      )}
    </div>
  );
}
