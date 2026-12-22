"use client";
import { useEffect, useMemo, useState } from "react";
import type { Address, Hex } from "viem";
import { useCapabilities, useConnection, usePublicClient, useSendCalls, useSendTransaction, useSwitchChain, useWaitForCallsStatus, useWriteContract } from "wagmi";
import { mainnet } from "wagmi/chains";
import { callsForAll, claimFee, dustCalls, finalizeArgs, guardCalls, outboxAbi, type Call } from "@/lib/actions";
import { FEE_BPS, robinhood, SWEEP_ROUTER } from "@/lib/chain";
import type { Finding, Report } from "@/lib/scanner/types";
import { Connect, short } from "./Connect";
import { PageTitle } from "./Chrome";
import { LOGO, LP_LOGO } from "@/lib/logos";
import { toolBySlug } from "@/lib/nav";
import { I } from "./Icons";

const L = LOGO;
const ICON: Record<string, string> = { lp_position: L.uni, launchpad_fees: L.eth, pons_fees: LP_LOGO.pons, pons_unswept: LP_LOGO.pons, uniswap_fees: L.uni, weth: L.eth, dust: L.usdc, holding: L.usdc, bridge: L.rhc };
const GLYPH: Record<string, keyof typeof I> = { approval: "shield", junk: "flame", nft: "image", airdrop: "parachute" };
const PAD: [RegExp, string][] = [[/bags/i, "bags"], [/bankr/i, "bankr"], [/o1/i, "o1-exchange"], [/klik/i, "klik"], [/uniswap|pools\.trade/i, "uniswap-launchpad"], [/long/i, "long-xyz"], [/clanker/i, "clanker"], [/realfun/i, "realfun"], [/flap/i, "flap"], [/launchhood/i, "launchhood"], [/robin|noxa/i, "robinfun-noxa"], [/cc0/i, "cc0-company"], [/winr/i, "winr"], [/trench/i, "trench"]];
function FindingIcon({ f }: { f: Finding }) {
  const g = GLYPH[f.kind];
  if (g) { const G = I[g]; return <span className="ic gl-s" style={{ width: 36, height: 36, borderRadius: 11 }}><G size={18} /></span>; }
  if (f.kind === "other_chain" && f.ref?.logo) return <img className="ic" src={`/logos/${f.ref.logo}.png`} alt="" />;
  const p = f.kind === "launchpad_fees" ? PAD.find(([r]) => r.test(String(f.ref?.platform ?? f.title)))?.[1] : undefined;
  return <img className="ic" src={(p && LP_LOGO[p]) || ICON[f.kind] || L.eth} alt="" />;
}
const PART: Record<string, string> = { pons: "Pons fees", launchpads: "launchpads", uniswap: "Uniswap positions", wallet: "tokens", approvals: "approvals", bridge: "withdrawals" };
const LOADING = ["Reading Pons fee escrows", "Checking your launches", "Reading Uniswap v3 and v4 positions", "Pricing token balances", "Checking bridge withdrawals", "Almost there"];

const usd = (n: number | null | undefined) => (n == null ? "—" : n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: n < 1 ? 4 : 2 }));
const amt = (n: number) => (n === 0 ? "0" : n < 0.0001 ? n.toExponential(2) : n.toLocaleString("en-US", { maximumSignificantDigits: 6 }));

/** Which findings can be acted on right now, and whether they start selected. */
/** X post for a share link: the card image comes from the link's preview. */
function xIntent(url: string) {
  const text = "RH Sweep found money my wallet had forgotten on Robinhood Chain. Creator fees, LP fees and dust, collected in one go.";
  const abs = url.startsWith("http") ? url : `${typeof window !== "undefined" ? window.location.origin : ""}${url}`;
  return `https://x.com/intent/post?text=${encodeURIComponent(text)}&url=${encodeURIComponent(abs)}`;
}

function actionable(f: Finding): { can: boolean; on: boolean; tag: string; why?: string } {
  switch (f.kind) {
    case "pons_fees": return { can: true, on: true, tag: "Claim" };
    case "launchpad_fees": return { can: true, on: true, tag: "Claim" };
    case "uniswap_fees": return { can: true, on: true, tag: "Collect" };
    case "weth": return { can: true, on: true, tag: "Unwrap" };
    case "dust": return SWEEP_ROUTER ? { can: true, on: true, tag: "Sweep" } : { can: false, on: false, tag: "Opens at launch", why: "Selling dust opens when the RH Sweep router goes live." };
    case "approval": return f.status === "review" ? { can: true, on: true, tag: "Revoke" } : { can: false, on: false, tag: "All good" };
    case "junk": return { can: true, on: false, tag: "Burn" };
    case "nft": return { can: true, on: false, tag: "Burn" };
    case "bridge": return { can: false, on: false, tag: f.status === "ready" ? "Finalize on Ethereum" : "Waiting" };
    case "pons_unswept": return (f.data as any)?.curves || (f.data as any)?.sweeps ? { can: true, on: true, tag: "Sweep + claim" } : { can: false, on: false, tag: "Swept by Pons" };
    case "lp_position": return { can: true, on: false, tag: "Withdraw" };
    case "airdrop": return SWEEP_ROUTER ? { can: true, on: false, tag: "Sell" } : { can: false, on: false, tag: "Keep" };
    case "other_chain": return { can: false, on: false, tag: `View on ${String(f.ref?.name ?? "explorer")}` };
    default: return { can: false, on: false, tag: "Holding" };
  }
}

/** Hashes packed into a call-batch id by wallets that sent one transaction per action (viem's fallback). */
function unpackIds(id?: string): { hashes: Hex[]; failed: number } | null {
  const MAGIC = "5792579257925792579257925792579257925792579257925792579257925792";
  if (!id || !id.endsWith(MAGIC)) return null;
  const parts = id.slice(2, -128).match(/.{64}/g) ?? [];
  const zero = "0".repeat(64);
  return { hashes: parts.filter((p) => p !== zero).map((p) => `0x${p}` as Hex), failed: parts.filter((p) => p === zero).length };
}

type Progress = { latest: number; pending: number; receipts: Record<string, boolean | null> };
/** Nonce and receipts through our own RPC (the public one rate-limits browsers that poll while a collect lands). */
async function progress(addr: string, hashes: Hex[] = []): Promise<Progress> {
  const r = await fetch(`/api/progress?address=${addr}${hashes.length ? `&hashes=${hashes.join(",")}` : ""}`, { cache: "no-store" });
  if (!r.ok) throw new Error("progress");
  return r.json();
}

export function Results({ address, only }: { address: string; only?: string }) {
  const tool = only ? toolBySlug(only) : undefined;
  const [all, setAll] = useState(false);
  const shows = (f: Finding) => all || !tool?.kinds || tool.kinds.includes(f.kind);
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState("");
  const [tick, setTick] = useState(0);
  const [picked, setPicked] = useState<Record<number, boolean>>({});
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [nonce, setNonce] = useState(0);

  const { address: me, chainId, isConnected } = useConnection();
  const { mutateAsync: switchChain } = useSwitchChain();
  const send = useSendCalls();
  // Wallets that batch (EIP-5792) report the batch status themselves. Wallets that send one transaction per action
  // return their hashes packed in the id; those are tracked here against our own RPC (some in-app wallets never
  // answer receipt lookups, which left the button on "Confirming…" forever).
  // Only wallets that say they can batch on this chain get one batched request; others (many in-app wallets accept
  // a batch and then never send it) get one transaction at a time, sent and tracked here.
  const caps = useCapabilities({ query: { enabled: isConnected } });
  const canBatch = ["supported", "ready"].includes(String((caps.data as any)?.[robinhood.id]?.atomic?.status ?? ""));
  const tx = useSendTransaction();
  const [manual, setManual] = useState<{ hashes: Hex[]; failed: number } | null>(null);
  const packed = useMemo(() => manual ?? unpackIds(send.data?.id), [manual, send.data?.id]);
  const native = useWaitForCallsStatus({ id: packed ? undefined : send.data?.id, query: { enabled: !!send.data?.id && !packed } });
  const rh = usePublicClient({ chainId: robinhood.id });
  const [track, setTrack] = useState<{ ok: Hex[]; bad: number; left: number; slow: boolean } | null>(null);
  // Progress comes from the wallet's nonce (how many of its transactions have landed) as well as from receipts:
  // some in-app wallets hand back ids that are not the real transaction hashes, so receipts alone never arrive.
  const [startNonce, setStartNonce] = useState<number | null>(null);
  const [batchSize, setBatchSize] = useState(0);
  // Batched requests: some wallets (EIP-7702 smart accounts among them) send every call as its own transaction and
  // never report the batch as finished. Watch the wallet's nonce too: once it has moved and stopped moving, or moved
  // by the number of calls, the batch is done and a fresh scan shows what actually landed.
  const [nonceDone, setNonceDone] = useState(false);
  const [moved, setMoved] = useState(0);
  useEffect(() => {
    setNonceDone(false);
    if (!send.data?.id || startNonce == null || !rh || !me) return;
    let live = true, last = startNonce, lastMove = Date.now();
    const t0 = Date.now();
    const poll = async () => {
      const n = await progress(me).then((p) => Math.max(p.latest, p.pending)).catch(() => rh.getTransactionCount({ address: me as Address, blockTag: "pending" })).catch(() => last);
      if (!live) return;
      if (n !== last) { last = n; lastMove = Date.now(); }
      const moved = last - startNonce;
      setMoved(Math.min(moved, batchSize));
      if (moved > 0 && (moved >= batchSize || Date.now() - lastMove > 8_000)) { setNonceDone(true); return; }
      if (Date.now() - t0 < 600_000) setTimeout(poll, 1500);
    };
    poll();
    return () => { live = false; };
  }, [send.data?.id, startNonce, rh, me, batchSize]);
  useEffect(() => {
    if (!packed || !rh) { setTrack(null); return; }
    let live = true;
    const t0 = Date.now(), got = new Map<Hex, boolean>();
    const n = packed.hashes.length;
    const tick = async () => {
      const want = packed.hashes.filter((h) => !got.has(h));
      let nonceNow: number | null = null;
      const p = me ? await progress(me, want).catch(() => null) : null;
      if (p) {
        nonceNow = p.latest;
        for (const [h, v] of Object.entries(p.receipts)) if (v !== null) got.set(h as Hex, v);
      } else {
        await Promise.all(want.map((h) => rh.getTransactionReceipt({ hash: h }).then((r: { status: string }) => got.set(h, r.status === "success")).catch(() => {})));
        if (me) nonceNow = await rh.getTransactionCount({ address: me as Address, blockTag: "latest" }).catch(() => null);
      }
      const landed = startNonce != null && nonceNow != null ? Math.max(0, nonceNow - startNonce) : 0;
      if (!live) return;
      const ok = packed.hashes.filter((h) => got.get(h) === true);
      const reverted = [...got.values()].filter((v) => !v).length;
      const done = Math.min(n, Math.max(got.size, landed));
      const left = n - done;
      // landed by nonce but no receipt for the hash we were given: count it as done (a fresh scan shows the result)
      setTrack({ ok: ok.length ? ok : done ? packed.hashes.slice(0, done) : [], bad: packed.failed + reverted, left, slow: Date.now() - t0 > 120_000 });
      if (left && Date.now() - t0 < 600_000) setTimeout(tick, 1500);
    };
    tick();
    return () => { live = false; };
  }, [packed, rh, startNonce, me]);
  const outcome: "success" | "failure" | "partial" | "pending" | null = packed
    ? !track ? "pending" : track.left ? "pending" : !track.bad ? "success" : track.ok.length ? "partial" : "failure"
    : native.data?.status === "success" ? "success" : native.data?.status === "failure" ? "failure" : nonceDone ? "success" : send.data?.id ? "pending" : null;
  const [sentAt, setSentAt] = useState(0);
  const [, setNow] = useState(0);
  useEffect(() => { if (outcome !== "pending" || packed) return; const t = setInterval(() => setNow(Date.now()), 5000); return () => clearInterval(t); }, [outcome, packed]);
  const nativeSlow = !packed && outcome === "pending" && sentAt > 0 && Date.now() - sentAt > 90_000;
  const [forceSingle, setForceSingle] = useState(false);
  const [ackN, setAckN] = useState(0); // signature count the user has seen and accepted
  useEffect(() => { setAckN(0); }, [picked]);
  useEffect(() => { if (nativeSlow) setForceSingle(true); }, [nativeSlow]);
  const doneTxs: string[] = packed ? (track?.ok ?? []) : (native.data?.receipts ?? []).map((r: any) => r.transactionHash).filter(Boolean);
  const status = { isLoading: outcome === "pending" && !track?.slow && !nativeSlow };
  const l1Write = useWriteContract();
  const [finalized, setFinalized] = useState<Record<string, string>>({});

  async function finalize(f: Finding) {
    const d: any = f.data;
    try {
      if (chainId !== mainnet.id) await switchChain({ chainId: mainnet.id });
      const hash = await l1Write.mutateAsync({ address: d.outbox, abi: outboxAbi, functionName: "executeTransaction", args: finalizeArgs(d), chainId: mainnet.id });
      setFinalized((x) => ({ ...x, [d.index]: hash }));
    } catch (e: any) {
      setMsg({ ok: false, text: /reject|denied/i.test(String(e?.message)) ? "You cancelled in your wallet." : String(e?.shortMessage || e?.message).slice(0, 180) });
    }
  }

  useEffect(() => {
    let live = true;
    setReport(null); setError(""); setTick(0);
    const t = setInterval(() => setTick((x) => x + 1), 4000);
    const show = (d: Report) => {
      setReport(d);
      const init: Record<number, boolean> = {};
      d.findings.forEach((f, i) => { init[i] = actionable(f).on; });
      setPicked(init);
    };
    // results arrive part by part: each line is the report so far, the last one is complete
    fetch(`/api/scan?address=${address}&stream=1${nonce || justSent(address) ? "&fresh=1" : ""}`).then(async (r) => {
      if (!r.ok || !r.body) { const d = await r.json().catch(() => ({})); throw new Error(d.error || "Scan failed"); }
      const reader = r.body.getReader(), dec = new TextDecoder();
      let buf = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let nl;
        while ((nl = buf.indexOf("\n")) >= 0) {
          const line = buf.slice(0, nl).trim(); buf = buf.slice(nl + 1);
          if (!line || !live) continue;
          const d = JSON.parse(line);
          if (d.error) throw new Error(d.error);
          show(d);
        }
      }
    }).catch((e) => live && setError(e.message)).finally(() => clearInterval(t));
    return () => { live = false; clearInterval(t); };
  }, [address, nonce]);

  const [share, setShare] = useState<string | null>(null);
  const [sharing, setSharing] = useState(false);
  /** Post what this scan found: the server signs the amount from its own copy of the scan. */
  const shareFound = async () => {
    const w = window.open("", "_blank"); // opened now so the browser does not block it as a popup
    setSharing(true);
    try {
      const r = await fetch("/api/share/found", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ address }) });
      const d = r.ok ? await r.json() : null;
      if (!d?.url) { w?.close(); return; }
      const abs = `${window.location.origin}${d.url}`;
      const text = `RH Sweep found ${usd(d.usd)} sitting unclaimed in my wallet on Robinhood Chain. Check yours:`;
      const intent = `https://x.com/intent/post?text=${encodeURIComponent(text)}&url=${encodeURIComponent(abs)}`;
      if (w) w.location.href = intent; else window.location.href = intent;
    } catch { w?.close(); } finally { setSharing(false); }
  };
  useEffect(() => {
    if ((outcome !== "success" && outcome !== "partial") || !me) return;
    const txs = doneTxs;
    if (!txs.length) return;
    fetch("/api/share", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ address: me, txs }) })
      .then((r) => (r.ok ? r.json() : null)).then((d) => d?.url && setShare(d.url)).catch(() => {});
  }, [outcome, me]);

  useEffect(() => {
    if (outcome === "success") setMsg({ ok: true, text: "Done. Your wallet has been updated. Scan again to see what's left." });
    if (outcome === "partial") setMsg({ ok: true, text: `${track?.ok.length} of ${(packed?.hashes.length ?? 0) + (packed?.failed ?? 0)} transactions went through; the rest were cancelled or reverted. Scan again to see what's left.` });
    if (outcome === "failure") setMsg({ ok: false, text: "The transaction reverted or was cancelled. Nothing was taken; try fewer items." });
    if (nativeSlow) setMsg({ ok: false, text: "Your wallet accepted the request but has not sent it. Open your wallet to check, or try again: RH Sweep will send one transaction at a time." });
    if (outcome === "pending" && !track && send.data?.id && batchSize > 1) setMsg({ ok: true, text: `Confirmed ${moved} of ${batchSize} transactions…` });
    if (outcome === "pending" && track) setMsg({ ok: true, text: track.slow
      ? `Still waiting on ${track.left} transaction${track.left === 1 ? "" : "s"}. Check your wallet's activity, or scan again later.`
      : `Confirmed ${packed!.hashes.length - track.left} of ${packed!.hashes.length} transactions…` });
    if (outcome === "success" || outcome === "partial") { const t = setTimeout(() => setNonce((n) => n + 1), 5000); return () => clearTimeout(t); } // refresh the list
  }, [outcome, track?.left, track?.slow, nativeSlow, moved]);

  const findings = report?.findings ?? [];
  const chosen = useMemo(() => findings.filter((f, i) => picked[i] && actionable(f).can && shows(f)), [findings, picked, all, only]);
  const visible = findings.filter(shows);
  const filtered = !!tool?.kinds && !all;
  const visUsd = visible.filter((f) => f.status !== "info" && f.kind !== "approval" && f.kind !== "holding").reduce((s, f) => s + (f.status === "estimate" || f.kind === "bridge" ? 0 : f.usd ?? 0), 0);
  const valueUsd = chosen.filter((f) => ["pons_fees", "launchpad_fees", "pons_unswept", "uniswap_fees", "weth", "dust", "lp_position", "airdrop"].includes(f.kind)).reduce((s, f) => s + (f.usd ?? 0), 0);
  const feeUsd = SWEEP_ROUTER ? (chosen.filter((f) => ["pons_fees", "launchpad_fees", "pons_unswept", "uniswap_fees", "dust", "lp_position", "airdrop"].includes(f.kind)).reduce((s, f) => s + (f.usd ?? 0), 0) * FEE_BPS) / 10_000 : 0;
  const owner = isConnected && me?.toLowerCase() === address.toLowerCase();
  const still = report?.pending ?? [];

  async function collect() {
    if (!report || !me) return;
    setMsg(null);
    try {
      if (chainId !== robinhood.id) { setBusy("Switching to Robinhood Chain…"); await switchChain({ chainId: robinhood.id }); }
      setBusy("Preparing…");
      // most valuable first: a wallet that signs one transaction at a time can stop early and keep the best part
      const byValue = [...chosen].sort((a, b) => (b.usd ?? -1) - (a.usd ?? -1));
      const calls: Call[] = callsForAll(byValue, me as Address);
      // dust and airdropped tokens the user chose to sell share one routed sweep
      const sell = chosen.filter((f) => f.kind === "dust" || f.kind === "airdrop").flatMap((f) => f.amounts).slice(0, 40);
      if (sell.length) {
        // never let a slow dust quote hold up the rest: past 45s, collect everything else and leave the dust for later
        const plan = await fetch("/api/plan", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ owner: me, items: sell.map((a) => ({ token: a.token, amount: a.raw })) }), signal: AbortSignal.timeout(45_000) })
          .then(async (r) => (r.ok ? r.json() : null)).catch(() => null);
        if (plan?.steps?.length) calls.push(...dustCalls(plan));
        else if (calls.length) setMsg({ ok: true, text: "Dust prices could not be quoted right now, so this collect leaves the dust in your wallet. Scan again later to sweep it." });
        else throw new Error("Could not price the dust right now. Try again in a minute.");
      }
      const fee = claimFee(report, chosen);
      if (fee.call) calls.push(fee.call);
      if (!calls.length) throw new Error("Nothing to send");
      guardCalls(calls, me as Address);
      if (!canBatch && calls.length > 3 && ackN !== calls.length) {
        setAckN(calls.length); setBusy("");
        setMsg({ ok: true, text: `Your wallet signs one transaction at a time, so this needs ${calls.length} signatures. The most valuable items go first; you can stop whenever you like.` });
        return;
      }
      setManual(null); send.reset(); setSentAt(Date.now()); markSent(address);
      setStartNonce(await progress(me as string).then((p) => p.latest).catch(() => rh ? rh.getTransactionCount({ address: me as Address, blockTag: "latest" }) : null).catch(() => null));
      if (canBatch && !forceSingle) {
        setBusy(`Confirm in your wallet (${calls.length} action${calls.length > 1 ? "s" : ""})…`);
        setBatchSize(calls.length);
        await send.mutateAsync({ calls, experimental_fallback: true } as any);
      } else {
        const hashes: Hex[] = [];
        let failed = 0;
        for (let i = 0; i < calls.length; i++) {
          setBusy(calls.length > 1 ? `Confirm ${i + 1} of ${calls.length} in your wallet…` : "Confirm in your wallet…");
          try {
            const c = calls[i] as any;
            hashes.push(await tx.mutateAsync({ to: c.to, data: c.data, value: c.value, chainId: robinhood.id }));
          } catch (e: any) {
            if (/reject|denied|cancel/i.test(String(e?.message))) { failed += calls.length - i; break; } // stop asking after a cancel
            failed++;
          }
        }
        if (!hashes.length) throw new Error(failed ? "You cancelled in your wallet." : "Nothing was sent");
        setManual({ hashes, failed });
      }
      setBusy(""); setAckN(0);
      setMsg({ ok: true, text: "Sent. Waiting for confirmation…" });
    } catch (e: any) {
      setBusy("");
      setMsg({ ok: false, text: /reject|denied/i.test(String(e?.message)) ? "You cancelled in your wallet." : String(e?.shortMessage || e?.message || e).slice(0, 180) });
    }
  }

  if (error) return (
    <section className="hero">
      <h1 className="h1" style={{ fontSize: 40 }}>The scan didn&apos;t finish.</h1>
      <p className="lead">{error}</p>
      <button className="pill green" onClick={() => setNonce((n) => n + 1)}>Try again</button>
    </section>
  );

  return (
    <>
      <PageTitle title={filtered ? tool!.name : "Wallet scan"} back={tool ? tool.href : "/"} />
      <section style={{ padding: "4px 0 18px", display: "flex", flexDirection: "column", alignItems: "center", gap: 8, textAlign: "center" }}>
        <span className="kicker">{report ? (filtered ? `Found in ${short(address)}` : `Waiting in ${short(address)}`) : `Scanning ${short(address)}`}</span>
        <span className="huge" style={{ fontSize: "clamp(40px, 10vw, 60px)", color: "var(--lime)" }}>
          {report && !(still.length && !(filtered ? visUsd : report.totals.claimableUsd + report.totals.sweepableUsd)) ? usd(filtered ? visUsd : report.totals.claimableUsd + report.totals.sweepableUsd) : "???"}
        </span>
        {report && !still.length && !filtered && report.totals.claimableUsd + report.totals.sweepableUsd >= 1 && (
          <button className="pill ghost share-found" onClick={shareFound} disabled={sharing}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/></svg>
            {sharing ? "Preparing card…" : "Share what you found"}
          </button>
        )}
        {report && !filtered && (report.totals.otherChainsUsd ?? 0) >= 1 && <span className="note">Plus {usd(report.totals.otherChainsUsd)} on Ethereum, Base or Arbitrum</span>}
        {report?.mode === "lite" && <div className="banner" style={{ textAlign: "left" }}>Quick scan: known tokens, launches, LP positions and withdrawals were checked. A full scan of every token, NFT and approval is coming.</div>}
      </section>

      <section className="panel">
        <div className="panel-in">
          <div className="panel-list">
            <div className="panel-head">
              <span>{report ? (still.length ? `Still checking ${still.map((m) => PART[m] ?? m).join(", ")}…` : `Block ${Number(report.block).toLocaleString("en-US")}`) : LOADING[Math.min(tick, LOADING.length - 1)] + "…"}</span>
              <span className="mono">{report ? `${visible.length} item${visible.length === 1 ? "" : "s"}` : "up to a minute"}</span>
            </div>
            {!report && [0, 1, 2, 3].map((i) => <div key={i} className="skeleton" />)}
            {report && filtered && findings.length > visible.length && <div className="banner ok" style={{ margin: "4px 0 10px", display: "flex", justifyContent: "space-between", gap: 12, alignItems: "center", flexWrap: "wrap" }}><span>Showing {tool!.name.toLowerCase()} only. {findings.length - visible.length} more item{findings.length - visible.length === 1 ? "" : "s"} found in this wallet.</span><button className="pill ghost" onClick={() => setAll(true)}>Show everything</button></div>}
            {report && !still.length && !visible.length && <div className="row"><div className="t"><b>Nothing left behind.</b><span>No fees, dust or risky approvals found for this wallet.</span></div></div>}
            {findings.map((f, i) => {
              if (!shows(f)) return null;
              const a = actionable(f);
              const tagClass = f.kind === "approval" && f.status === "review" ? "red" : a.can ? "" : f.kind === "bridge" || f.kind === "pons_unswept" ? "amber" : "grey";
              return (
                <div key={i} style={{ borderTop: "1px solid var(--line-2)", padding: "14px 0" }}>
                  <div className="row" style={{ borderTop: 0, padding: 0 }}>
                    {owner && a.can ? <input type="checkbox" className="check" checked={!!picked[i]} onChange={(e) => setPicked((p) => ({ ...p, [i]: e.target.checked }))} aria-label={`Include ${f.title}`} /> : null}
                    <FindingIcon f={f} />
                    <div className="t"><b>{f.title}</b><span title={f.detail}>{f.action}{f.status === "estimate" ? " · estimate" : ""}</span></div>
                    <span className="v" style={{ color: ["pons_fees", "launchpad_fees", "uniswap_fees"].includes(f.kind) ? "var(--green)" : "var(--ink)" }}>{f.usd != null ? usd(f.usd) : "—"}</span>
                    {f.kind === "bridge" && owner && (f.data as any)?.proof ? (
                      finalized[(f.data as any).index]
                        ? <a className="tag" href={`https://etherscan.io/tx/${finalized[(f.data as any).index]}`} target="_blank" rel="noreferrer">Sent ↗</a>
                        : <button className="tag amber" style={{ border: 0 }} disabled={l1Write.isPending} onClick={() => finalize(f)}>Finalize on Ethereum</button>
                    ) : f.kind === "other_chain" && f.ref?.explorer ? <a className="tag grey" href={String(f.ref.explorer)} target="_blank" rel="noreferrer">{a.tag} ↗</a>
                    : <span className={`tag ${tagClass}`} title={a.why}>{a.tag}</span>}
                  </div>
                  {f.amounts.length > 0 && (
                    <div className="amounts">
                      {f.amounts.slice(0, 6).map((x) => <span key={x.token}>{amt(x.amount)} {x.symbol}</span>)}
                      {f.amounts.length > 6 && <span>+{f.amounts.length - 6} more</span>}
                    </div>
                  )}
                  {f.detail && ["junk", "approval", "nft", "pons_unswept"].includes(f.kind) && <div className="amounts" style={{ fontFamily: "var(--sans)" }}>{f.detail.slice(0, 220)}</div>}
                </div>
              );
            })}
            {!!still.length && <div className="skeleton" />}
          </div>

          <div className="panel-side">
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <small>{owner ? "Selected to collect" : "This wallet can collect"}</small>
              <span className="big">{report ? usd(owner ? valueUsd : report.totals.claimableUsd + report.totals.sweepableUsd) : "…"}</span>
              <small>
                {owner
                  ? feeUsd > 0 ? `Fee ${usd(feeUsd)} (0.5%). Revokes and burns are free.` : "No fee on this batch."
                  : "Connect this wallet to collect. Paid out in ETH, fee shown before you sign."}
              </small>
              {report && report.totals.estimateUsd > 0 && <small>Plus about {usd(report.totals.estimateUsd)} not swept yet on Pons.</small>}
              {report && (report.totals.otherChainsUsd ?? 0) >= 1 && <small>Plus {usd(report.totals.otherChainsUsd)} on other chains, shown below.</small>}
              {report && !owner && (report.totals.lpUsd ?? 0) >= 1 && <small>Plus {usd(report.totals.lpUsd)} of liquidity in Uniswap pools, withdrawable.</small>}
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              {msg && <div className={`banner ${msg.ok ? "ok" : ""}`}>{msg.text}</div>}
              {!isConnected ? <Connect label="Connect wallet to collect" className="cta" />
                : !owner ? <small>You are connected as {short(me)}. Only the owner of {short(address)} can collect.</small>
                : <button className="cta" disabled={!report || !!still.length || !chosen.length || !!busy || status.isLoading} onClick={collect}>
                    {busy || (still.length ? "Finishing the scan…" : null) || (status.isLoading ? "Confirming…" : chosen.length ? (ackN ? `Start: ${ackN} signatures` : `Collect ${chosen.length} item${chosen.length > 1 ? "s" : ""}`) : "Select items to collect")}
                  </button>}
              {isConnected && owner && !share && <small className="terms-note">By signing you agree to the <a href="/terms">Terms of use</a>.</small>}
              {share && <div className="sharebar">
                <a className="cta" href={xIntent(share)} target="_blank" rel="noreferrer">Share on X</a>
                <a className="outline" href={share}>View card</a>
              </div>}
              {msg?.ok && (outcome === "success" || outcome === "partial" || !!track?.slow) && <button className="pill ghost" onClick={() => { setMsg(null); setShare(null); setNonce((n) => n + 1); }}>Scan again</button>}
            </div>
          </div>
        </div>
      </section>
    </>
  );
}

// After a collect, a reload must not show the scan cached from before it: remember the send for ten minutes.
const SENT_KEY = (a: string) => `rhsweep:sent:${a.toLowerCase()}`;
function markSent(a: string) { try { localStorage.setItem(SENT_KEY(a), String(Date.now() + 10 * 60_000)); } catch { /* storage off */ } }
function justSent(a: string) { try { return Number(localStorage.getItem(SENT_KEY(a)) || 0) > Date.now(); } catch { return false; } }
