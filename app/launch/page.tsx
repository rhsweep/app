"use client";
import { useEffect, useRef, useState } from "react";
import { Brand } from "@/components/Logo";

// Owner-only helper, unlisted: launches $RHSWEEP through the Pons Launch API. Pons signs and sends the launch from
// its own wallets and pays the gas and launch fee; the token is tied to the wallet that owns the API key.
const DEV = "0xcb0D4f1a909D102747cdc8630De2f832c87147D7";
type Res = { http: number; error?: { code: string; message: string; retry_after?: number }; [k: string]: any };
const api = (action: string, extra: Record<string, unknown> = {}): Promise<Res> =>
  fetch("/api/owner/pons", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action, ...extra }) }).then((r) => r.json());

export default function Launch() {
  const [key, setKey] = useState("");
  const [tax, setTax] = useState("1");
  const [buyback, setBuyback] = useState(false);
  const [status, setStatus] = useState<Res | null>(null);
  const [limits, setLimits] = useState<Res | null>(null);
  const [preview, setPreview] = useState<Res | null>(null);
  const [launch, setLaunch] = useState<Res | null>(null);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const idem = useRef<string>("");

  useEffect(() => { api("status").then(setStatus).catch(() => {}); }, []);
  const taxBps = Math.round(Number(tax || "0") * 100);
  const taxOk = Number.isFinite(taxBps) && taxBps >= 0 && taxBps <= 1000;
  const keyOk = /^pons_[A-Za-z0-9_-]{8,}$/.test(key.trim());
  const show = (r: Res) => { if (r.error) { setErr(`${r.error.code}: ${r.error.message}${r.error.retry_after ? ` (retry in ${r.error.retry_after}s)` : ""}`); return false; } return true; };

  async function check() {
    setErr(""); setBusy("Checking…"); setPreview(null);
    try {
      const l = await api("limits", { key: key.trim() }); setLimits(l);
      if (!show(l)) return;
      const p = await api("preview", { key: key.trim(), taxBps, buyback }); setPreview(p); show(p);
    } finally { setBusy(""); }
  }

  async function go() {
    setErr(""); setBusy("Sending to Pons…");
    idem.current ||= crypto.randomUUID();
    try {
      let r = await api("launch", { key: key.trim(), taxBps, buyback, idem: idem.current });
      setLaunch(r);
      if (!show(r) || !r.id) return;
      setBusy("Launching…");
      for (let i = 0; i < 120; i++) {
        await new Promise((ok) => setTimeout(ok, Math.max(1000, Number(r.poll_after_ms) || 2000)));
        r = { ...r, ...(await api("poll", { key: key.trim(), id: r.id })) };
        setLaunch(r);
        if (["confirmed", "failed", "expired"].includes(r.status)) break;
      }
      if (r.status === "failed" || r.status === "expired") { setErr(`${r.status}${r.error ? `: ${r.error.code} ${r.error.message ?? ""}` : ""}. Nothing was spent; you can send it again.`); idem.current = ""; }
    } finally { setBusy(""); }
  }

  const token: string | undefined = launch?.status === "confirmed" ? launch.token : undefined;
  const field = { width: "100%", border: "1px solid var(--line)", borderRadius: 10, padding: "12px 14px", fontSize: 15, background: "transparent", color: "inherit" } as const;
  const row = { display: "flex", justifyContent: "space-between", gap: 16, fontSize: 14, padding: "9px 0", borderBottom: "1px solid var(--line)" } as const;
  return (
    <div className="wrap" style={{ maxWidth: 720 }}>
      <nav className="nav"><Brand /></nav>
      <section style={{ padding: "120px 0 80px", display: "flex", flexDirection: "column", gap: 18 }}>
        <span className="kicker">Owner tools</span>
        <h1 className="h2" style={{ fontSize: 40 }}>Launch $RHSWEEP with the Pons API</h1>
        <p style={{ margin: 0, color: "var(--muted)", lineHeight: 1.6 }}>
          Pons sends the launch from its own wallets and pays the gas and launch fee. The token and its creator fees belong to the wallet that owns the API key, so create the key on ponsfamily.com while signed in with the dev wallet {DEV.slice(0, 6)}…{DEV.slice(-4)}.
        </p>
        <div style={{ display: "flex", gap: 16, alignItems: "center" }}>
          <img src="/token/rhsweep.png" alt="" width={72} height={72} style={{ borderRadius: 18 }} />
          <div><div style={{ fontSize: 22, fontWeight: 500 }}>RH Sweep</div><div className="mono" style={{ color: "var(--soft)" }}>$RHSWEEP</div></div>
        </div>
        <div>
          <div style={row}><span>Pair</span><span>ETH</span></div>
          <div style={row}><span>X</span><span className="mono">x.com/rhsweep</span></div>
          <div style={row}><span>Website</span><span className="mono">rhsweep.com</span></div>
          <div style={row}><span>Dev buy</span><span>None (the API never buys at launch)</span></div>
          <div style={row}><span>Pons API</span><span>{status ? (status.error ? status.error.code : status.accepting_launches === false ? "not accepting launches now" : status.gas_above_cap ? "online, gas above the sponsored cap (launch waits)" : "online, accepting launches") : "…"}</span></div>
        </div>
        <label>Pons API key (pons_live_…)<input style={field} type="password" autoComplete="off" spellCheck={false} placeholder="Paste it here, not in a chat" value={key} onChange={(e) => setKey(e.target.value)} /></label>
        <small style={{ color: "var(--soft)", marginTop: -10 }}>Used only for this page's requests to Pons. It is not saved anywhere.</small>
        <label>Creator tax on trades, % (0 to 10)<input style={field} inputMode="decimal" value={tax} onChange={(e) => setTax(e.target.value.replace(",", "."))} /></label>
        <label style={{ display: "flex", gap: 10, alignItems: "center", fontSize: 15 }}><input type="checkbox" checked={buyback} onChange={(e) => setBuyback(e.target.checked)} />Turn on Pons buyback for this token</label>
        <button className="pill" style={{ padding: 14, fontSize: 15 }} disabled={!keyOk || !taxOk || !!busy || !!token} onClick={check}>{busy === "Checking…" ? busy : "1. Check (preview, nothing is spent)"}</button>
        {limits && !limits.error && <small style={{ color: "var(--soft)" }}>Launches today from this wallet: {limits.wallet_launches_today ?? 0}. Next launch possible in {limits.next_launch_in_secs ?? 0}s.</small>}
        {preview && !preview.error && <div className="banner ok">Preview passed: Pons validated the details and simulated the launch.{preview.predicted_token ? <> Expected address <b className="mono">{preview.predicted_token}</b>.</> : null}</div>}
        <button className="pill green" style={{ padding: 16, fontSize: 16 }} disabled={!keyOk || !taxOk || !!busy || !!token || !preview || !!preview.error} onClick={go}>
          {busy && busy !== "Checking…" ? busy : token ? "Launched" : "2. Launch $RHSWEEP"}
        </button>
        {launch && !token && launch.status && <small style={{ color: "var(--soft)" }}>Status: {launch.status}{launch.held_for_gas ? " (waiting for gas to come down)" : ""}{launch.tx_hash ? ` · tx ${launch.tx_hash.slice(0, 10)}…` : ""}</small>}
        {err && <div className="banner">{err}</div>}
        {token && (
          <div className="banner ok">
            $RHSWEEP is live. Contract: <b className="mono">{token}</b><br />
            <a href={`https://ponsfamily.com/token/${token}`} target="_blank" rel="noreferrer">Open on Pons ↗</a> · <a href={`https://explorer.mainnet.chain.robinhood.com/tx/${launch!.tx_hash}`} target="_blank" rel="noreferrer">Transaction ↗</a>
          </div>
        )}
      </section>
    </div>
  );
}
