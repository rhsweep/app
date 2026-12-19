"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { isAddress } from "viem";

const boost = (on: boolean) => window.dispatchEvent(new CustomEvent("sweep:boost", { detail: on }));

export function ScanBox({ initial = "", only, note = "Free, read-only scan. No wallet connection needed.", button = "Scan wallet", placeholder = "Paste a wallet address" }: { initial?: string; only?: string; note?: string; button?: string; placeholder?: string }) {
  const router = useRouter();
  const [value, setValue] = useState(initial);
  const [error, setError] = useState("");
  const go = (e: React.FormEvent) => {
    e.preventDefault();
    const v = value.trim();
    if (!isAddress(v)) return setError("That doesn't look like a wallet address (0x… 42 characters).");
    setError("");
    boost(true);
    router.push(`/scan/${v}${only ? `?only=${only}` : ""}`);
  };
  return (
    <>
      <form className="scanbox" onSubmit={go}>
        <label htmlFor="addr" style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)" }}>Wallet address</label>
        <input id="addr" placeholder={placeholder} value={value} onChange={(e) => setValue(e.target.value)} onFocus={() => boost(true)} onBlur={() => boost(false)} autoComplete="off" spellCheck={false} inputMode="text" />
        <button type="submit">{button}</button>
      </form>
      {error ? <span className="err">{error}</span> : note ? <span className="note">{note}</span> : null}
    </>
  );
}
