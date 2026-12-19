"use client";
import { useMemo, useState } from "react";
import { encodeFunctionData, erc20Abi, formatUnits, isAddress, parseUnits, type Address } from "viem";
import { useBalance, useConnection, useReadContracts, useSendCalls, useSwitchChain, useWaitForCallsStatus } from "wagmi";
import { Footer, Nav, PageTitle } from "@/components/Chrome";
import { robinhood } from "@/lib/chain";

const MAX = 200;
type Row = { line: number; to: Address; raw: string; ok: boolean; err?: string };

/** Bulk send: ETH or one token to many addresses, batched into one confirmation where the wallet supports it. */
export default function BulkSend() {
  const { address, chainId, isConnected } = useConnection();
  const { mutateAsync: switchChain } = useSwitchChain();
  const send = useSendCalls();
  const status = useWaitForCallsStatus({ id: send.data?.id });
  const [token, setToken] = useState("");
  const [text, setText] = useState("");
  const [msg, setMsg] = useState("");

  const isToken = isAddress(token);
  const meta = useReadContracts({
    contracts: isToken ? [
      { address: token as Address, abi: erc20Abi, functionName: "decimals", chainId: robinhood.id },
      { address: token as Address, abi: erc20Abi, functionName: "symbol", chainId: robinhood.id },
      { address: token as Address, abi: erc20Abi, functionName: "balanceOf", args: [address ?? "0x0000000000000000000000000000000000000000"], chainId: robinhood.id },
    ] : [],
    query: { enabled: isToken },
  });
  const eth = useBalance({ address, chainId: robinhood.id, query: { enabled: !!address } });
  const decimals = isToken ? Number(meta.data?.[0]?.result ?? 18) : 18;
  const symbol = isToken ? String(meta.data?.[1]?.result ?? "token") : "ETH";
  const balance = isToken ? (meta.data?.[2]?.result as bigint | undefined) : eth.data?.value;

  const rows: Row[] = useMemo(() => text.split("\n").map((l, i) => ({ l: l.trim(), i })).filter((x) => x.l).map(({ l, i }) => {
    const [to, amt] = l.split(/[\s,;]+/);
    if (!isAddress(to ?? "")) return { line: i + 1, to: to as Address, raw: "0", ok: false, err: "bad address" };
    try {
      const raw = parseUnits(amt ?? "", decimals);
      return raw > 0n ? { line: i + 1, to: to as Address, raw: raw.toString(), ok: true } : { line: i + 1, to: to as Address, raw: "0", ok: false, err: "amount must be above 0" };
    } catch { return { line: i + 1, to: to as Address, raw: "0", ok: false, err: "bad amount" }; }
  }), [text, decimals]);

  const good = rows.filter((r) => r.ok);
  const total = good.reduce((s, r) => s + BigInt(r.raw), 0n);
  const bad = rows.filter((r) => !r.ok);
  const enough = balance == null || total <= balance;
  const can = isConnected && good.length > 0 && good.length <= MAX && !bad.length && enough && (!isToken || meta.isSuccess);

  async function go() {
    setMsg("");
    try {
      if (chainId !== robinhood.id) await switchChain({ chainId: robinhood.id });
      const calls = good.map((r) => isToken
        ? { to: token as Address, data: encodeFunctionData({ abi: erc20Abi, functionName: "transfer", args: [r.to, BigInt(r.raw)] }) }
        : { to: r.to, value: BigInt(r.raw) });
      await send.mutateAsync({ calls, experimental_fallback: true } as any);
      setMsg("Sent. Waiting for confirmation…");
    } catch (e: any) { setMsg(/reject|denied/i.test(String(e?.message)) ? "You cancelled in your wallet." : String(e?.shortMessage || e?.message).slice(0, 180)); }
  }

  const field = { width: "100%", border: "1px solid var(--line)", borderRadius: 14, padding: "12px 14px", fontFamily: "var(--mono)", fontSize: 14 } as const;
  return (
    <div className="wrap app">
      <Nav />
      <PageTitle title="Bulk send" back="/tools" />
      <section style={{ padding: "36px 0 80px", display: "flex", flexWrap: "wrap", gap: 32 }}>
        <div style={{ flex: "1 1 520px", minWidth: 0, display: "flex", flexDirection: "column", gap: 16 }}>
          <p style={{ margin: 0, color: "var(--muted)", lineHeight: 1.6 }}>Send ETH or one token to up to {MAX} addresses. Wallets that support batching confirm it once; others ask for each transfer. No fee.</p>
          <label style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 14, color: "var(--muted)" }}>
            Token address (leave empty for ETH)
            <input style={field} placeholder="0x… or empty for ETH" value={token} onChange={(e) => setToken(e.target.value.trim())} />
          </label>
          <label style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 14, color: "var(--muted)" }}>
            Recipients: one per line, address and amount
            <textarea style={{ ...field, minHeight: 220, resize: "vertical" }} placeholder={"0xabc…123, 0.01\n0xdef…456 0.025"} value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} />
          </label>
          {bad.length > 0 && <div className="banner">{bad.slice(0, 5).map((b) => `Line ${b.line}: ${b.err}`).join(" · ")}{bad.length > 5 ? ` · +${bad.length - 5} more` : ""}</div>}
        </div>
        <aside style={{ flex: "1 1 300px", minWidth: 0, alignSelf: "flex-start", background: "radial-gradient(120% 90% at 100% 0%, rgba(210,247,107,.13), transparent 55%), #0a120e", border: "1px solid var(--line)", color: "var(--ink)", borderRadius: 22, padding: 28, display: "flex", flexDirection: "column", gap: 14 }}>
          <small style={{ color: "var(--muted)" }}>Total</small>
          <span className="big" style={{ fontSize: 40 }}>{formatUnits(total, decimals)} {symbol}</span>
          <small style={{ color: "var(--muted)" }}>{good.length} recipient{good.length === 1 ? "" : "s"}{balance != null ? ` · balance ${Number(formatUnits(balance, decimals)).toLocaleString("en-US", { maximumFractionDigits: 6 })} ${symbol}` : ""}</small>
          {!enough && <div className="banner">Not enough {symbol} for this total.</div>}
          {good.length > MAX && <div className="banner">Up to {MAX} recipients per batch.</div>}
          {msg && <div className={`banner ${status.data?.status === "success" ? "ok" : ""}`}>{status.data?.status === "success" ? "Done. All transfers confirmed." : msg}</div>}
          <button className="cta" disabled={!can || send.isPending || status.isLoading} onClick={go}>
            {!isConnected ? "Connect a wallet first" : send.isPending ? "Confirm in your wallet…" : status.isLoading ? "Confirming…" : `Send to ${good.length || 0}`}
          </button>
        </aside>
      </section>
      <Footer />
    </div>
  );
}
