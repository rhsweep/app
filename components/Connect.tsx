"use client";
import { useEffect, useRef, useState } from "react";
import { useAppKit } from "@reown/appkit/react";
import { useConnection, useDisconnect } from "wagmi";

import { short } from "@/lib/format";
export { short };

/** Connect / account button. Connecting opens the Reown wallet modal; once connected, a small menu
 *  (scan this wallet, switch wallet, disconnect) that closes on a click anywhere outside it. */
export function Connect({ label = "Connect wallet", className = "pill" }: { label?: string; className?: string }) {
  const { address, isConnected, isConnecting, isReconnecting } = useConnection();
  const { mutate: disconnect } = useDisconnect();
  const { open: openModal } = useAppKit();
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

  if (!isConnected) {
    return (
      <button className={className} onClick={() => openModal({ view: "Connect" })}>
        {isConnecting && !isReconnecting ? "Connecting…" : label}
      </button>
    );
  }
  return (
    <div className="menu-wrap" ref={ref}>
      <button className={className} onClick={() => setOpen((o) => !o)} aria-expanded={open}>{short(address)}</button>
      {open && (
        <div className="menu" role="menu">
          <a href={`/scan/${address}`} onClick={() => setOpen(false)}><button>Scan this wallet</button></a>
          <button onClick={() => { setOpen(false); openModal({ view: "Account" }); }}>Wallet details</button>
          <button onClick={() => { disconnect(); setOpen(false); }}>Disconnect</button>
        </div>
      )}
    </div>
  );
}
