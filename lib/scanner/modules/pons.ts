// Pons creator fees (v2 and v3).
//  1. Claimable now: ETH + token balances credited to the wallet in each Pons fee escrow (v2 escrows and the v3 escrow).
//  2. Not yet swept: fees still sitting in a v2 bonding curve (before graduation), in the v2 v4 hook
//     (after graduation), or in the v3 hook waiting for the Pons collector. Amounts here are estimates.
import { encodeAbiParameters, encodeFunctionData, keccak256, parseAbi, parseAbiItem, toEventSelector, type Address, type Hex } from "viem";
import { ponsCurve, ponsEscrow, ponsFactory } from "../abis";
import { addrFromTopic, client, indexLogsPaged, logsAll, logsFromOwnTxs, pool, reads, topicAddr } from "../chain";
import { PONS, ZERO } from "../config";
import { amounts, sumUsd } from "../tokens";
import type { Ctx, Finding, ModuleResult } from "../types";
import hookAbi from "../abi/hook.json";
import { finding } from "./launchpads";
import quoteTokens from "../data/pons-quote-tokens.json";

const curveEscrowAbi = parseAbi(["function feeEscrow() view returns (address)"]);
const TOKEN_LAUNCHED = toEventSelector(parseAbiItem("event TokenLaunched(address indexed token, address indexed curve, address indexed deployer, address pairToken, uint256 launchConfigId, uint256 graduationThreshold)"));
// v3 factory: LaunchCreated(token, creator, pairToken) — pairToken is address(0) for ETH pairs
const V3_LAUNCHED = "0x842c5bda411a0e2bd89d5c6ff6127908991b5ace838b8ffea29341800846f331" as Hex;
// v3 hook launches(poolId) -> (exists, ?, token, ?, creator, feeRecipient, ...); collector pending(poolId) -> (..., total fees waiting)
const V3_LAUNCH_INFO = "0xad091230", V3_PENDING = "0xac776a06";
// The protocol's cut of a v3 collection has run between 7.5% and 15% per launch; count 85% as the creator's part.
const V3_CREATOR_SHARE = 85n;
const RECIPIENT_UPDATED = toEventSelector(parseAbiItem("event CreatorFeeRecipientUpdated(address indexed token, address indexed previousRecipient, address indexed newRecipient)"));

// Fee-recipient changes on a factory, all of them, kept per server instance: filtering this list is instant, while a
// filtered search on the busy v2 factory takes 10-15s. Until the list is loaded (in the background) the search is used.
const recip = new Map<string, { to: bigint; logs: any[]; at: number; busy?: Promise<void> }>();
function loadRecipients(f: Address) {
  const k = f.toLowerCase(), cur = recip.get(k);
  if (cur?.busy || (cur && Date.now() - cur.at < 60_000)) return;
  const restore = () => (cur && cur.at ? recip.set(k, { to: cur.to, logs: cur.logs, at: cur.at }) : recip.delete(k));
  const busy = (async () => {
    const add = await indexLogsPaged(f, RECIPIENT_UPDATED, cur?.to ?? 0n);
    if (!add) { restore(); return; }
    const seen = new Set((cur?.logs ?? []).map((l) => `${l.transactionHash}:${l.logIndex}`));
    const logs = (cur?.logs ?? []).concat(add.filter((l: any) => !seen.has(`${l.transactionHash}:${l.logIndex}`)));
    const to = logs.reduce((m: bigint, l: any) => (l.blockNumber > m ? l.blockNumber : m), cur?.to ?? 0n);
    recip.set(k, { to, logs, at: Date.now() });
  })().catch(() => { restore(); });
  recip.set(k, { ...(cur ?? { to: 0n, logs: [], at: 0 }), busy });
}
async function recipientUpdates(f: Address, wallet: Address) {
  const cur = recip.get(f.toLowerCase());
  loadRecipients(f);
  if (cur && cur.at) { const want = topicAddr(wallet); return cur.logs.filter((l) => l.topics[3]?.toLowerCase() === want); }
  // The filtered search on the busy v2 factory can take 10-15s. Give it a few seconds; if it is still running, go on
  // without it (escrow balances are read for every asset anyway) and let it finish in the background, where its
  // answer is cached for the next scan.
  const search = logsAll([RECIPIENT_UPDATED, null, null, topicAddr(wallet)], f);
  return Promise.race([search, new Promise<any[]>((r) => setTimeout(() => r([]), 5000))]);
}

const ownOr = async (wallet: Address, factory: Address, topic0: Hex, fallback: () => Promise<any[]>) =>
  (await logsFromOwnTxs(wallet, [factory], topic0)) ?? fallback();

export async function discoverLaunches(wallet: Address): Promise<{ tokens: Address[]; notes: string[] }> {
  const notes: string[] = [];
  const set = new Set<string>();
  // onchain: launches this wallet deployed, and launches whose fee recipient was moved to it
  // (the public RPC wants one address per query for long ranges)
  const [found, v3] = await Promise.all([
    Promise.all(PONS.factories.flatMap((f) => [
      // launches the wallet sent itself are in its own transactions (one cheap lookup); a filtered search of the
      // factory's whole history is slow, so it is only the fallback
      ownOr(wallet, f, TOKEN_LAUNCHED, () => logsAll([TOKEN_LAUNCHED, null, null, topicAddr(wallet)], f)),
      recipientUpdates(f, wallet),
    ])),
    logsAll([V3_LAUNCHED, null, topicAddr(wallet)], PONS.v3.factory).catch(() => { notes.push("pons v3 launches unavailable"); return []; }),
  ]);
  const v1 = await Promise.all(PONS.v1.map((v) => ownOr(wallet, v.factory, V1_LAUNCHED, () => logsAll([V1_LAUNCHED, null, topicAddr(wallet)], v.factory)).then((ls) => ls.map((l) => ({ l, locker: v.locker }))).catch(() => { notes.push("pons v1 launches unavailable"); return []; })));
  const v1Mine = new Set<string>();
  for (const { l, locker } of v1.flat()) {
    const t = addrFromTopic(l.topics[1]); if (!t) continue;
    v1Of.set(t, locker); v1Mine.add(t); // v1 tokens are kept out of the v2/v3 checks below
  }
  v1ByWallet.set(wallet.toLowerCase(), v1Mine);
  for (const l of found.flat()) { const t = addrFromTopic(l.topics[1]); if (t) set.add(t); }
  for (const l of v3) {
    const t = addrFromTopic(l.topics[1]); if (!t) continue;
    set.add(t); v3Pair.set(t.toLowerCase(), (addrFromTopic(l.topics[3]) ?? ZERO).toLowerCase() as Address);
  }
  // Pons profile API catches launches made through forwarders/launchers
  try {
    const r = await fetch(PONS.profileApi + wallet.toLowerCase(), { signal: AbortSignal.timeout(10_000) });
    if (r.ok) {
      const d: any = await r.json();
      for (const l of d.launches || []) if (/^0x[0-9a-fA-F]{40}$/.test(l?.address)) set.add(l.address.toLowerCase());
    } else notes.push(`pons profile api ${r.status}`);
  } catch (e) { notes.push("pons profile api unavailable"); }
  return { tokens: [...set].filter((t) => !v1Mine.has(t)).slice(0, 300) as Address[], notes };
}

// v1: TokenLaunched(token indexed, deployer indexed, dexFactory indexed, ...) on the v1 factories
const V1_LAUNCHED = "0xdb51ea9ad51ab453a65a4cb7e60c3cb378c9501bb002609f8f97778fb6c4235a" as Hex;
const v1Abi = parseAbi(["function collectFees(address token)"]);
const v1Of = new Map<string, Address>(); // v1 token -> its locker

// show only the assets that have a price (v1 rewards also pay in the launch token itself, often worthless)
function priced(f: Finding | null): Finding[] {
  if (!f) return [];
  const a = (f.amounts ?? []).filter((x: any) => (x.usd ?? 0) > 0.01);
  if (!a.length) return [];
  return [{ ...f, title: "Pons V1 creator rewards", amounts: a, usd: a.reduce((t: number, x: any) => t + (x.usd ?? 0), 0) }];
}

/** v1 creator rewards: simulate collectFees(token) on the right locker from the wallet and count what it receives. */
async function v1Fees(wallet: Address): Promise<Finding[]> {
  const mine = [...(v1ByWallet.get(wallet.toLowerCase()) ?? [])].map((t) => [t, v1Of.get(t)!] as const).slice(0, 60);
  if (!mine.length) return [];
  const calls = mine.map(([token, locker]) => ({ to: locker, data: encodeFunctionData({ abi: v1Abi, functionName: "collectFees", args: [token as Address] }) }));
  // one simulation for all; if any one reverts, try them one by one and keep those that pay
  const all = await finding("Pons V1", wallet, calls, `${calls.length} launch${calls.length > 1 ? "es" : ""}`, "https://ponsfamily.com");
  if (all) return priced(all);
  const ok: typeof calls = [];
  for (const c of calls.slice(0, 20)) if (await finding("Pons V1", wallet, [c], "1 launch", "https://ponsfamily.com")) ok.push(c);
  if (!ok.length) return [];
  const f = await finding("Pons V1", wallet, ok, `${ok.length} launch${ok.length > 1 ? "es" : ""}`, "https://ponsfamily.com");
  return priced(f);
}
const v1ByWallet = new Map<string, Set<string>>();

// v3 launch token -> its pair token (ZERO = ETH), learned from the v3 factory's launch events
const v3Pair = new Map<string, Address>();

function v3PoolId(token: Address, pair: Address): Hex {
  const a = pair.toLowerCase(), b = token.toLowerCase();
  const [c0, c1] = a < b ? [a, b] : [b, a];
  return keccak256(encodeAbiParameters(
    [{ type: "address" }, { type: "address" }, { type: "uint24" }, { type: "int24" }, { type: "address" }],
    [c0 as Address, c1 as Address, 0, PONS.v3.tickSpacing, PONS.v3.hook],
  ));
}
const word = (d: Hex | undefined, i: number) => (d && d.length >= 2 + 64 * (i + 1) ? BigInt("0x" + d.slice(2 + 64 * i, 2 + 64 * (i + 1))) : null);

/** v3 fees still in the hook for launches that pay this wallet. Swept to the v3 escrow by the Pons collector. */
async function v3Pending(wallet: Address, launches: Address[]) {
  const keys = launches.map((t) => ({ t, pair: v3Pair.get(t.toLowerCase()) ?? ZERO })).map((k) => ({ ...k, pid: v3PoolId(k.t, k.pair) }));
  const out: { token: Address; raw: bigint; launch: Address }[] = [];
  const res = await Promise.all(keys.map(async (k) => {
    const info = await client.call({ to: PONS.v3.hook, data: (V3_LAUNCH_INFO + k.pid.slice(2)) as Hex }).catch(() => null);
    const d = info?.data;
    if (!d || word(d, 0) !== 1n) return null; // not a v3 launch under this key
    const recipient = ("0x" + d.slice(2 + 64 * 5 + 24, 2 + 64 * 6)).toLowerCase();
    if (recipient !== wallet.toLowerCase()) return null;
    const p = await client.call({ to: PONS.v3.collector, data: (V3_PENDING + k.pid.slice(2)) as Hex }).catch(() => null);
    const total = word(p?.data, 4);
    return total && total > 0n ? { token: k.pair, raw: (total * V3_CREATOR_SHARE) / 100n, launch: k.t } : null;
  }));
  for (const r of res) if (r) out.push(r);
  return out;
}

export const launchesOf = new Map<string, Promise<{ tokens: Address[]; notes: string[] }>>();
export function discover(wallet: Address) {
  const k = wallet.toLowerCase();
  if (!launchesOf.has(k)) launchesOf.set(k, discoverLaunches(wallet));
  return launchesOf.get(k)!;
}

export async function pons(ctx: Ctx): Promise<ModuleResult> {
  const w = ctx.wallet;
  const { tokens: launches, notes: n0 } = await discover(w);
  const notes = [...n0];
  const findings: Finding[] = [];
  findings.push(...await v1Fees(w).catch(() => { notes.push("pons v1 rewards read failed"); return []; }));

  // ---- 1. escrow balances (ETH + every quote asset + launch tokens) ----
  const assets = [...new Set([...quoteTokens.map((q) => q.address.toLowerCase()), ...launches.map((t) => t.toLowerCase())])] as Address[];
  const calls = PONS.escrows.flatMap((escrow) => [
    { escrow, token: ZERO, call: { address: escrow, abi: ponsEscrow, functionName: "balanceOf", args: [w] } },
    ...assets.map((token) => ({ escrow, token, call: { address: escrow, abi: ponsEscrow, functionName: "balanceOfToken", args: [w, token] } })),
  ]);
  const bal = await reads<bigint>(calls.map((c) => c.call as any));
  const unreadable = bal.filter((b) => b == null).length;
  if (unreadable) notes.push(`${unreadable} escrow reads failed`);
  const byEscrow = new Map<string, { token: Address; raw: bigint }[]>();
  calls.forEach((c, i) => {
    const b = bal[i];
    if (b && b > 0n) byEscrow.set(c.escrow, [...(byEscrow.get(c.escrow) || []), { token: c.token as Address, raw: b }]);
  });
  for (const [escrow, rows] of byEscrow) {
    const a = await amounts(rows);
    if (!a.length) continue;
    findings.push({
      kind: "pons_fees", title: "Pons creator fees", amounts: a, usd: sumUsd(a), status: "ready",
      action: `Claim from the Pons fee escrow (${a.map((x) => x.symbol).join(", ")})`,
      ref: { escrow },
      data: { escrow, eth: rows.some((r) => r.token === ZERO), tokens: rows.filter((r) => r.token !== ZERO).map((r) => r.token) },
    });
  }

  // ---- 2. unswept fees on curves / hook (estimate) ----
  if (launches.length) {
    const factory = PONS.factories[0];
    const info = await reads<any>(launches.map((t) => ({ address: factory, abi: ponsFactory, functionName: "getLaunchedToken", args: [t] })));
    const [hook] = await reads<Address>([{ address: factory, abi: ponsFactory, functionName: "memeHook" }]);
    const mine = launches.map((t, i) => ({ t, l: info[i] })).filter((x) => x.l?.exists && x.l.creatorFeeRecipient.toLowerCase() === w.toLowerCase());
    // GraduationPhase: 0 = on the bonding curve, 2 = graduated to the Uniswap v4 pool
    const curves = mine.filter((x) => Number(x.l.phase) === 0);
    const grads = mine.filter((x) => Number(x.l.phase) === 2);

    const cr = await reads<any>(curves.flatMap((x) => [
      { address: x.l.curve, abi: ponsCurve, functionName: "quoteFeeBalance" },
      { address: x.l.curve, abi: ponsCurve, functionName: "creatorTaxBalance" },
      { address: x.l.curve, abi: ponsCurve, functionName: "protocolFeeShareBps" },
    ]));
    // curves: the creator (fee recipient or deployer) may call sweepFees, so these become one-click
    const curveRows: { token: Address; raw: bigint; launch: Address; curve: Address }[] = [];
    curves.forEach((x, i) => {
      const fee = cr[i * 3] as bigint | null, tax = cr[i * 3 + 1] as bigint | null, share = cr[i * 3 + 2];
      if (fee == null) return;
      const creatorPart = (fee * BigInt(10_000 - Number(share ?? 0))) / 10_000n + (tax ?? 0n);
      if (creatorPart > 0n) curveRows.push({ token: x.l.pairToken as Address, raw: creatorPart, launch: x.t, curve: x.l.curve });
    });
    // Only offer curves whose sweep this wallet can actually run now: some revert (dust-sized fees,
    // or the wallet is no longer the one allowed to sweep), and one reverting call would sink a batched collect.
    const sweepData = encodeFunctionData({ abi: parseAbi(["function sweepFees(uint256 minOut)"]), functionName: "sweepFees", args: [0n] });
    const sweepable = new Set<string>();
    await pool(curveRows, 4, async (r) => {
      try { await client.call({ account: w, to: r.curve, data: sweepData }); sweepable.add(r.curve.toLowerCase()); } catch { /* not sweepable by this wallet now */ }
    });
    const dropped = curveRows.length - sweepable.size;
    if (dropped) notes.push(`${dropped} Pons curve sweep${dropped > 1 ? "s" : ""} would revert for this wallet, left out`);
    curveRows.splice(0, curveRows.length, ...curveRows.filter((r) => sweepable.has(r.curve.toLowerCase())));
    // graduated pools: sweeping may need the Pons operator (InternalSwapRequiresOperator), so info only
    const hookRows: { token: Address; raw: bigint; launch: Address; poolId?: Hex; hook?: Address }[] = [];

    if (hook && grads.length) {
      const keys = grads.map((x) => {
        const quote = (x.l.pairToken as string).toLowerCase(), meme = x.t.toLowerCase();
        const [c0, c1] = quote < meme ? [quote, meme] : [meme, quote];
        const poolId = keccak256(encodeAbiParameters(
          [{ type: "address" }, { type: "address" }, { type: "uint24" }, { type: "int24" }, { type: "address" }],
          [c0 as Address, c1 as Address, Number(x.l.poolFee), Number(x.l.tickSpacing), hook],
        ));
        return { x, poolId, quote: quote as Address };
      });
      const hr = await reads<any>(keys.flatMap((k) => [
        { address: hook, abi: hookAbi as any, functionName: "pendingFees", args: [k.poolId, k.quote] },
        { address: hook, abi: hookAbi as any, functionName: "pendingCreatorTax", args: [k.poolId, k.quote] },
        { address: hook, abi: hookAbi as any, functionName: "launches", args: [k.poolId] },
      ]));
      keys.forEach((k, i) => {
        const fee = hr[i * 3] as bigint | null, tax = hr[i * 3 + 1] as bigint | null, l = hr[i * 3 + 2];
        if (fee == null || !l?.[0]) return; // not registered under this key
        const share = Number(l[8] ?? 0); // protocolFeeShareBps snapshot
        const creatorPart = (fee * BigInt(10_000 - share)) / 10_000n + (tax ?? 0n);
        if (creatorPart > 0n) hookRows.push({ token: k.quote, raw: creatorPart, launch: k.x.t, poolId: k.poolId as Hex, hook });
      });
    }
    // Graduated v2 pools: the launch's creator may sweep the hook itself while its pending fees are all in the
    // quote token (memecoin fees need the Pons operator's swap). Offer the ones whose sweep simulates for this wallet.
    const poolSweeps: { row: (typeof hookRows)[number]; data: Hex }[] = [];
    await pool(hookRows.filter((r) => r.poolId && r.hook), 4, async (r) => {
      for (const data of [
        encodeFunctionData({ abi: parseAbi(["function sweepPoolFees(bytes32,uint256,uint256)"]), functionName: "sweepPoolFees", args: [r.poolId!, 0n, 0n] }),
        encodeFunctionData({ abi: parseAbi(["function sweepPoolFees(bytes32,uint256)"]), functionName: "sweepPoolFees", args: [r.poolId!, 0n] }),
      ]) {
        try { await client.call({ account: w, to: r.hook!, data }); poolSweeps.push({ row: r, data }); return; } catch { /* next form, or operator only */ }
      }
    });
    if (poolSweeps.length) {
      const swept = new Set(poolSweeps.map((p) => p.row));
      hookRows.splice(0, hookRows.length, ...hookRows.filter((r) => !swept.has(r)));
      const rows = poolSweeps.map((p) => p.row);
      const a = await amounts(rows.map(({ token, raw }) => ({ token, raw })));
      const [escrow] = await reads<Address>([{ address: rows[0].hook!, abi: curveEscrowAbi, functionName: "feeEscrow" }]);
      findings.push({
        kind: "pons_unswept", title: `Pons fees in ${rows.length} graduated pool${rows.length > 1 ? "s" : ""}`, amounts: a, usd: sumUsd(a), status: "estimate",
        action: "Sweep the pool and claim, in one go",
        detail: "Fees still inside the graduated pool's hook. You can sweep them yourself instead of waiting for Pons; your share is estimated from the protocol split.",
        ref: { launches: rows.map((r) => r.launch).join(","), venue: "hook" },
        data: { escrow: escrow ?? PONS.escrows[0], sweeps: poolSweeps.map((p) => ({ to: p.row.hook, data: p.data })), pairs: [...new Set(rows.map((r) => r.token.toLowerCase()))] },
      });
    }
    if (curveRows.length) {
      const a = await amounts(curveRows.map(({ token, raw }) => ({ token, raw })));
      const [escrow] = await reads<Address>([{ address: curveRows[0].curve, abi: curveEscrowAbi, functionName: "feeEscrow" }]);
      findings.push({
        kind: "pons_unswept", title: `Pons fees still on ${curveRows.length} curve${curveRows.length > 1 ? "s" : ""}`, amounts: a, usd: sumUsd(a), status: "estimate",
        action: "Sweep the curve and claim, in one go",
        detail: "Fees still inside the bonding curve. Your share is estimated from the protocol split; the exact amount is set when you sweep.",
        ref: { launches: curveRows.map((r) => r.launch).join(","), venue: "curve" },
        data: { escrow: escrow ?? PONS.escrows[0], curves: curveRows.map((r) => r.curve), pairs: [...new Set(curveRows.map((r) => r.token.toLowerCase()))] },
      });
    }
    // v3 launches: anything not known to the v2 factory is tried as a v3 pool (ETH pair unless the factory said otherwise)
    const v3Candidates = launches.filter((t, i) => !info[i]?.exists);
    const v3Rows = v3Candidates.length ? await v3Pending(w, v3Candidates).catch(() => { notes.push("pons v3 pending read failed"); return []; }) : [];
    hookRows.push(...v3Rows);
    if (hookRows.length) {
      const a = await amounts(hookRows.map(({ token, raw }) => ({ token, raw })));
      findings.push({
        kind: "pons_unswept", title: "Pons fees waiting to be swept", amounts: a, usd: sumUsd(a), status: "waiting",
        action: "Swept by Pons, then claimable here",
        detail: "Fees in a graduated v2 pool or a v3 pool are swept by Pons on a schedule. Once swept they show up here as claimable Pons creator fees. v3 amounts are an estimate of your share.",
        ref: { launches: hookRows.map((r) => r.launch).join(","), venue: "hook" },
      });
    }
    notes.push(`${launches.length} launches found, ${mine.length} v2 and ${v3Rows.length} v3 with fees waiting for this wallet`);
  }
  return { findings, notes };
}
