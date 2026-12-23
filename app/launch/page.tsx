"use client";
import { useEffect, useState } from "react";
import { decodeEventLog, formatEther, isAddress, parseEther, toHex, type Address, type Hex } from "viem";
import { useConnection, usePublicClient, useSwitchChain, useWaitForTransactionReceipt, useWriteContract } from "wagmi";
import { Connect } from "@/components/Connect";
import { Brand } from "@/components/Logo";
import { robinhood } from "@/lib/chain";
import { ponsV3Abi } from "@/lib/ponsV3Abi";

// Owner-only helper: launches $RHSWEEP straight on the Pons v3 factory from the connected wallet.
// Not linked from the site and not indexed. The wallet signs; nothing here holds a key.
const FACTORY = "0x134216de473810945cd63d6c874e7a5c42e64ced" as Address;
const DEV = "0xcb0D4f1a909D102747cdc8630De2f832c87147D7";
const ETH_PAIR = "0x0000000000000000000000000000000000000000" as Address;
const CONFIG = 0n;
const TOKEN = {
  name: "RH Sweep",
  symbol: "RHSWEEP",
  logo: "https://rhsweep.com/token/rhsweep.png",
  description: "The official token of RH Sweep, the wallet cleaner for Robinhood Chain. Scan any wallet for unclaimed creator fees, LP fees and dust across every launchpad on the chain, then collect it all in one signature, paid out in ETH. rhsweep.com",
  socials: { twitter: "https://x.com/rhsweep", telegram: "", discord: "", website: "https://rhsweep.com", farcaster: "" },
};

export default function Launch() {
  const { address, chainId, isConnected } = useConnection();
  const pc = usePublicClient({ chainId: robinhood.id });
  const { mutateAsync: switchChain } = useSwitchChain();
  const write = useWriteContract();
  const receipt = useWaitForTransactionReceipt({ hash: write.data, chainId: robinhood.id });
  const [fee, setFee] = useState<bigint | null>(null);
  const [econ, setEcon] = useState<Hex | null>(null);
  const [maxTax, setMaxTax] = useState(1000);
  const [bal, setBal] = useState<bigint | null>(null);
  const [tax, setTax] = useState("1");
  const [buyback, setBuyback] = useState(false);
  const [devBuy, setDevBuy] = useState("0");
  const [err, setErr] = useState("");
  const [checked, setChecked] = useState<string>("");

  useEffect(() => {
    if (!pc) return;
    pc.readContract({ address: FACTORY, abi: ponsV3Abi, functionName: "launchFee" }).then((v) => setFee(v as bigint)).catch(() => {});
    pc.readContract({ address: FACTORY, abi: ponsV3Abi, functionName: "previewLaunchEconomics", args: [CONFIG, ETH_PAIR] }).then((v) => setEcon(v as Hex)).catch(() => {});
    pc.readContract({ address: FACTORY, abi: ponsV3Abi, functionName: "maxCreatorTaxBps" }).then((v) => setMaxTax(Number(v))).catch(() => {});
  }, [pc]);
  useEffect(() => { if (pc && address) pc.getBalance({ address }).then(setBal).catch(() => {}); }, [pc, address, receipt.data]);

  const taxBps = Math.round(Number(tax || "0") * 100);
  let buyWei = 0n; try { buyWei = parseEther(devBuy || "0"); } catch {}
  const value = (fee ?? 0n) + buyWei;
  const taxOk = Number.isFinite(taxBps) && taxBps >= 0 && taxBps <= maxTax;
  const isDev = !!address && address.toLowerCase() === DEV.toLowerCase();
  const ready = isConnected && fee != null && !!econ && taxOk && isAddress(address ?? "");
  const short = bal != null && bal < value + parseEther("0.0003");

  const params = () => ({
    name: TOKEN.name, symbol: TOKEN.symbol, logo: TOKEN.logo, description: TOKEN.description, socials: TOKEN.socials,
    creatorFeeRecipient: address as Address, creatorTaxBps: taxBps, buybackEnabled: buyback, expectedEconomics: econ!,
    salt: toHex(crypto.getRandomValues(new Uint8Array(32))),
  });

  async function launch() {
    setErr(""); setChecked("");
    try {
      if (chainId !== robinhood.id) await switchChain({ chainId: robinhood.id });
      const p = params();
      const args = [p, CONFIG, ETH_PAIR, buyWei, 0n] as const;
      // dry run first, so a bad parameter fails here and not in the wallet
      const sim = await pc!.simulateContract({ account: address!, address: FACTORY, abi: ponsV3Abi, functionName: "launchTokenInstant", args, value });
      setChecked(`Checked: the launch goes through and the token lands at ${(sim.result as any)[0]}.`);
      await write.mutateAsync({ address: FACTORY, abi: ponsV3Abi, functionName: "launchTokenInstant", args, value, chainId: robinhood.id, gas: 2_600_000n });
    } catch (e: any) { setErr(String(e?.shortMessage || e?.message).slice(0, 260)); }
  }

  let token: string | null = null;
  for (const l of receipt.data?.logs ?? []) {
    try { const d = decodeEventLog({ abi: ponsV3Abi, data: l.data, topics: l.topics }); if (d.eventName === "TokenLaunchedInstant") token = (d.args as any).token; } catch {}
  }

  const field = { width: "100%", border: "1px solid var(--line)", borderRadius: 10, padding: "12px 14px", fontSize: 15, background: "transparent", color: "inherit" } as const;
  const row = { display: "flex", justifyContent: "space-between", gap: 16, fontSize: 14, padding: "9px 0", borderBottom: "1px solid var(--line)" } as const;
  return (
    <div className="wrap" style={{ maxWidth: 720 }}>
      <nav className="nav"><Brand /><Connect /></nav>
      <section style={{ padding: "120px 0 80px", display: "flex", flexDirection: "column", gap: 18 }}>
        <span className="kicker">Owner tools</span>
        <h1 className="h2" style={{ fontSize: 40 }}>Launch $RHSWEEP on Pons</h1>
        <p style={{ margin: 0, color: "var(--muted)", lineHeight: 1.6 }}>
          One transaction from your wallet straight to the Pons v3 factory: the token is created with a 1B supply and goes into a Uniswap v4 pool paired with ETH, liquidity locked.
        </p>
        <div style={{ display: "flex", gap: 16, alignItems: "center" }}>
          <img src={TOKEN.logo} alt="" width={72} height={72} style={{ borderRadius: 18 }} />
          <div><div style={{ fontSize: 22, fontWeight: 500 }}>{TOKEN.name}</div><div className="mono" style={{ color: "var(--soft)" }}>${TOKEN.symbol}</div></div>
        </div>
        <div>
          <div style={row}><span>Description</span><span style={{ color: "var(--muted)", textAlign: "right", maxWidth: 440 }}>{TOKEN.description}</span></div>
          <div style={row}><span>X</span><span className="mono">{TOKEN.socials.twitter}</span></div>
          <div style={row}><span>Website</span><span className="mono">{TOKEN.socials.website}</span></div>
          <div style={row}><span>Pair</span><span>ETH</span></div>
          <div style={row}><span>Creator fees go to</span><span className="mono">{address ? `${address.slice(0, 6)}…${address.slice(-4)}` : "the connected wallet"}</span></div>
          <div style={row}><span>Launch fee</span><span className="mono">{fee != null ? `${formatEther(fee)} ETH` : "…"}</span></div>
        </div>
        <label>Creator tax on trades, % (max {maxTax / 100}%)<input style={field} inputMode="decimal" value={tax} onChange={(e) => setTax(e.target.value.replace(",", "."))} /></label>
        <label>Dev buy at launch, ETH (0 for none)<input style={field} inputMode="decimal" value={devBuy} onChange={(e) => setDevBuy(e.target.value.replace(",", "."))} /></label>
        <label style={{ display: "flex", gap: 10, alignItems: "center", fontSize: 15 }}><input type="checkbox" checked={buyback} onChange={(e) => setBuyback(e.target.checked)} />Turn on Pons buyback for this token</label>
        {isConnected && !isDev && <div className="banner">This is not the RH Sweep dev wallet ({DEV.slice(0, 6)}…{DEV.slice(-4)}). The page will still work, but the creator would be {address}.</div>}
        {short && <div className="banner">This wallet has {formatEther(bal!)} ETH. It needs about {formatEther(value + parseEther("0.0003"))} ETH (launch fee, dev buy and gas).</div>}
        {!isConnected ? <Connect /> : (
          <button className="pill green" style={{ padding: 16, fontSize: 16 }} disabled={!ready || write.isPending || receipt.isLoading || !!token} onClick={launch}>
            {write.isPending ? "Confirm in your wallet…" : receipt.isLoading ? "Launching…" : token ? "Launched" : `Launch $RHSWEEP · ${formatEther(value)} ETH`}
          </button>
        )}
        {checked && !token && <small style={{ color: "var(--soft)" }}>{checked}</small>}
        {err && <div className="banner">{err}</div>}
        {receipt.data?.status === "reverted" && <div className="banner">The transaction reverted. Nothing was launched.</div>}
        {token && (
          <div className="banner ok">
            $RHSWEEP is live. Contract: <b className="mono">{token}</b><br />
            <a href={`https://ponsfamily.com/token/${token}`} target="_blank" rel="noreferrer">Open on Pons ↗</a> · <a href={`https://explorer.mainnet.chain.robinhood.com/address/${token}`} target="_blank" rel="noreferrer">Explorer ↗</a>
          </div>
        )}
      </section>
    </div>
  );
}
