// Uncollected Uniswap v3 fees inside launchpad lockers (quote side only: WETH, USDG, stock tokens).
// Computed from fee-growth math with view calls only (positions, pool fee growth, tick data) batched through
// Multicall3, checked against exact collect() simulations. Used by scripts/lp-snapshot.mts and the daily schedule.
import { createPublicClient, encodeAbiParameters, encodeFunctionData, formatUnits, http, keccak256, parseAbi, type Address } from "viem";
import quoteTokens from "./scanner/data/pons-quote-tokens.json";
import { prices } from "./scanner/prices";
import { ALCHEMY_KEY, LOGS_RPC_URL, MULTICALL3, RPC_URL, USDG, WETH } from "./scanner/config";

export const NPM = "0x73991a25c818bf1f1128deaab1492d45638de0d3" as Address;
const V3_FACTORY = "0x1f7d7550b1b028f7571e69a784071f0205fd2efa" as Address;

export const LOCKERS: Record<string, { slug: string; addr: Address; key: string }> = {
  LaunchHood: { slug: "launchhood", key: "launchhood", addr: "0x99B79154Ff4Fc0e313549B809254B02722631ee0" },
  RobinFun: { slug: "robinfun-noxa", key: "robinfun", addr: "0x173d8370B4F67535D406F2F46168ec48aa03d26E" },
  Noxa: { slug: "robinfun-noxa", key: "noxa", addr: "0x7F03effbd7ceB22A3f80Dd468f67eF27826acD85" },
  WINR: { slug: "winr", key: "winr", addr: "0xfDf0Be1BAaD1ea8Ad003e1f488e77544Eb4a6Ce8" },
  Trench: { slug: "trench", key: "trench", addr: "0x74a40b65320c717F0ECF74f68CcB910edCd08e22" },
  "Pons V1": { slug: "pons", key: "pons-v1", addr: "0x736D76699C26D0d966744cAe304C000d471f7F35" },
  "Pons V1 (legacy)": { slug: "pons", key: "pons-v1-legacy", addr: "0x31ca5E101941A93A7DD6d0497928700625CF54B5" },
};

export type TopLaunch = { token: string; symbol?: string; usd: number };
export type LockerSnapshot = {
  slug: string; locker: Address; positions: number; withQuote: number; failed: number; usd: number;
  assets: { token: string; amount: number; usd: number }[]; top: TopLaunch[]; at: string;
  raw?: { sums: Record<string, string>; launches: Record<string, [string, string]> }; // for merging partial runs
};

const abi = parseAbi([
  "function balanceOf(address) view returns (uint256)", "function tokenOfOwnerByIndex(address,uint256) view returns (uint256)",
  "function positions(uint256) view returns (uint96, address, address token0, address token1, uint24 fee, int24, int24, uint128 liquidity, uint256, uint256, uint128 owed0, uint128 owed1)",
  "function getPool(address,address,uint24) view returns (address)",
  "function slot0() view returns (uint160, int24 tick, uint16, uint16, uint16, uint8, bool)",
  "function feeGrowthGlobal0X128() view returns (uint256)", "function feeGrowthGlobal1X128() view returns (uint256)",
  "function ticks(int24) view returns (uint128, int128, uint256 outside0, uint256 outside1, int56, uint160, uint32, bool)",
  "function symbol() view returns (string)",
]);
const M = 1n << 256n, Q128 = 1n << 128n;
const sub = (a: bigint, b: bigint) => ((a - b) % M + M) % M;
const QUOTES = new Map<string, number>([[WETH.toLowerCase(), 18], [USDG.toLowerCase(), 6], ...quoteTokens.map((q) => [q.address.toLowerCase(), q.decimals] as [string, number])]);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// The public RPC needs slow, one-at-a-time batches; Alchemy takes several in parallel.
const PAR = ALCHEMY_KEY ? 6 : 1, PAUSE = ALCHEMY_KEY ? 0 : 400, BATCH = ALCHEMY_KEY ? 500 : 300;
const client = createPublicClient({ transport: http(RPC_URL, { retryCount: 0, timeout: 60_000 }) });
// logs: Alchemy's free tier only takes 10-block ranges, so they go to the public RPC (or the Alchemy plan with ALCHEMY_LOGS=1)
const logClient = LOGS_RPC_URL === RPC_URL ? client : createPublicClient({ transport: http(LOGS_RPC_URL, { retryCount: 0, timeout: 60_000 }) });

async function retry<T>(fn: () => Promise<T>, what: string): Promise<T> {
  for (let i = 0; ; i++) {
    try { return await fn(); } catch (e: any) {
      if (/exceeds limit|more than \d+ results|range/i.test(String(e?.details || e?.message))) throw e; // caller splits the range
      if (i > 12) throw new Error(`${what}: ${String(e?.shortMessage || e).slice(0, 80)}`);
      await sleep(String(e?.status || e?.details || e).includes("429") ? 61_000 : 3_000 * (i + 1));
    }
  }
}
const mc1 = (calls: any[]) => retry(() => client.multicall({ contracts: calls, allowFailure: true, multicallAddress: MULTICALL3, batchSize: 0 }), "multicall") as Promise<any[]>;
// a busy RPC fails single calls inside a batch: ask again for the ones that failed
async function mcOne(calls: any[], passes = 4) {
  const out = await mc1(calls);
  for (let pass = 0; pass < passes; pass++) {
    const bad = out.map((x, i) => (x.status === "success" ? -1 : i)).filter((i) => i >= 0);
    if (!bad.length) break;
    await sleep(2_000 * (pass + 1));
    const again = await mc1(bad.map((i) => calls[i]));
    bad.forEach((i, j) => { if (again[j].status === "success") out[i] = again[j]; });
  }
  return out;
}
/** All calls in batches, PAR batches at a time. Results keep the input order. */
async function mc(calls: any[], log?: (done: number) => void, batch = BATCH, passes = 4): Promise<any[]> {
  const out: any[] = new Array(calls.length);
  const chunks: number[] = []; for (let s = 0; s < calls.length; s += batch) chunks.push(s);
  let next = 0, done = 0;
  await Promise.all(Array.from({ length: PAR }, async () => {
    while (next < chunks.length) {
      const s = chunks[next++];
      const r = await mcOne(calls.slice(s, s + batch), passes);
      r.forEach((x, i) => (out[s + i] = x));
      done += r.length; log?.(done);
      if (PAUSE) await sleep(PAUSE);
    }
  }));
  return out;
}

/** `range` limits the run to position indexes [from, to) so a very large locker can be done in parts and merged. */
export async function snapshotLocker(name: string, log: (m: string) => void = () => {}, range?: [number, number]): Promise<LockerSnapshot> {
  const { addr, slug } = LOCKERS[name];
  const n = Number(await retry(() => client.readContract({ address: NPM, abi, functionName: "balanceOf", args: [addr] }), "balanceOf"));
  const from = range ? Math.min(range[0], n) : 0, to = range ? Math.min(range[1], n) : n;
  const idr = await mc(Array.from({ length: to - from }, (_, i) => ({ address: NPM, abi, functionName: "tokenOfOwnerByIndex", args: [addr, BigInt(from + i)] })));
  const ids = idr.filter((x) => x?.status === "success").map((x) => x.result as bigint);
  type P = { t0: string; t1: string; fee: number; lo: number; hi: number; liq: bigint; in0: bigint; in1: bigint; o0: bigint; o1: bigint; pool?: string };
  const pr = await mc(ids.map((id) => ({ address: NPM, abi, functionName: "positions", args: [id] })));
  const pos: P[] = [];
  pr.forEach((x) => {
    if (x?.status !== "success") return;
    const [, , a, b, fee, lo, hi, liq, in0, in1, o0, o1] = x.result;
    if (QUOTES.has(a.toLowerCase()) || QUOTES.has(b.toLowerCase())) pos.push({ t0: a.toLowerCase(), t1: b.toLowerCase(), fee: Number(fee), lo: Number(lo), hi: Number(hi), liq, in0, in1, o0, o1 });
  });
  log(`${name}: ${n} positions, ${pos.length} with a quote side`);
  const gr = await mc(pos.map((p) => ({ address: V3_FACTORY, abi, functionName: "getPool", args: [p.t0, p.t1, p.fee] })));
  gr.forEach((x, i) => { if (x?.status === "success") pos[i].pool = (x.result as string).toLowerCase(); });
  const needed = new Map<string, Set<number>>();
  for (const p of pos) if (p.pool) { const t = needed.get(p.pool) ?? new Set<number>(); t.add(p.lo); t.add(p.hi); needed.set(p.pool, t); }
  const keys: string[] = [], calls: any[] = [];
  for (const [pool, ticks] of needed) {
    keys.push(`${pool}:s`, `${pool}:g0`, `${pool}:g1`);
    calls.push({ address: pool, abi, functionName: "slot0" }, { address: pool, abi, functionName: "feeGrowthGlobal0X128" }, { address: pool, abi, functionName: "feeGrowthGlobal1X128" });
    for (const t of ticks) { keys.push(`${pool}:t${t}`); calls.push({ address: pool, abi, functionName: "ticks", args: [t] }); }
  }
  let shown = 0;
  const sr = await mc(calls, (d) => { if (d - shown >= 50_000) { shown = d; log(`${name}: pool data ${d}/${calls.length}`); } });
  const st = new Map<string, any>();
  sr.forEach((x, i) => { if (x?.status === "success") st.set(keys[i], x.result); });

  const sums = new Map<string, bigint>();
  const perLaunch = new Map<string, { quote: string; raw: bigint }>(); // launch token -> quote-side fees
  let failed = 0;
  for (const p of pos) {
    const k = p.pool, s0 = k && st.get(`${k}:s`), g0 = k && st.get(`${k}:g0`), g1 = k && st.get(`${k}:g1`), tl = k && st.get(`${k}:t${p.lo}`), th = k && st.get(`${k}:t${p.hi}`);
    if (!s0 || g0 == null || g1 == null || !tl || !th) { failed++; continue; }
    const tick = Number(s0[1]);
    const inside = (g: bigint, lo: bigint, hi: bigint) => sub(sub(g, tick >= p.lo ? lo : sub(g, lo)), tick < p.hi ? hi : sub(g, hi));
    const f0 = p.o0 + (p.liq * sub(inside(g0, tl[2], th[2]), p.in0)) / Q128;
    const f1 = p.o1 + (p.liq * sub(inside(g1, tl[3], th[3]), p.in1)) / Q128;
    const add = (q: string, v: bigint, launch: string) => {
      if (v <= 0n) return;
      sums.set(q, (sums.get(q) ?? 0n) + v);
      const cur = perLaunch.get(launch);
      if (!cur || cur.quote === q) perLaunch.set(launch, { quote: q, raw: (cur?.raw ?? 0n) + v });
    };
    if (QUOTES.has(p.t0)) add(p.t0, f0, p.t1);
    if (QUOTES.has(p.t1)) add(p.t1, f1, p.t0);
  }
  const raw = { sums: Object.fromEntries([...sums].map(([k, v]) => [k, v.toString()])), launches: Object.fromEntries([...perLaunch].map(([k, v]) => [k, [v.quote, v.raw.toString()] as [string, string]])) };
  return finish(name, n, pos.length, failed, sums, perLaunch, raw);
}

/** Prices, totals and top launches from raw per-asset and per-launch sums (also used to merge partial runs). */
export async function finish(name: string, n: number, withQuote: number, failed: number, sums: Map<string, bigint>, perLaunch: Map<string, { quote: string; raw: bigint }>, raw?: LockerSnapshot["raw"]): Promise<LockerSnapshot> {
  const { addr, slug } = LOCKERS[name] ?? { addr: "0x0000000000000000000000000000000000000000" as Address, slug: "" };
  const px = await prices([...sums.keys()] as Address[]);
  const usdOf = (t: string, raw: bigint) => Number(formatUnits(raw, QUOTES.get(t)!)) * (px.get(t)?.usd ?? 0);
  let usd = 0;
  const assets = [...sums].map(([t, raw]) => { const u = usdOf(t, raw); usd += u; return { token: t, amount: Number(formatUnits(raw, QUOTES.get(t)!)), usd: Math.round(u * 100) / 100 }; });
  // the launches with the most fees waiting (tokens only, never wallets)
  const ranked = [...perLaunch].map(([token, v]) => ({ token, usd: usdOf(v.quote, v.raw) })).sort((a, b) => b.usd - a.usd).slice(0, 8).filter((x) => x.usd >= 1);
  const syms = ranked.length ? await mcOne(ranked.map((r) => ({ address: r.token, abi, functionName: "symbol" }))) : [];
  const top = ranked.map((r, i) => ({ token: r.token, symbol: syms[i]?.status === "success" ? String(syms[i].result).slice(0, 24) : undefined, usd: Math.round(r.usd) }));
  return { slug, locker: addr, positions: n, withQuote, failed, usd: Math.round(usd), assets, top, at: new Date().toISOString(), raw };
}

// ------------------------------------------------------------------ Bankr (Doppler pools) and Uniswap Liquidity Launchpad
const DOPPLER = "0x4e3468951d49f2eea976ed0d6e75ffcb44a9a544";
const AIRLOCK = "0xeb7c034704ef8dcd2d32324c1545f62fb4ad0862";
const AIRLOCK_CREATE = "0x68ff1cfcdcf76864161555fc0de1878d8f83ec6949bf351df74d8a4a1a2679ab"; // Create(asset, numeraire indexed, initializer, poolOrHook)
const dopplerStateAbi = parseAbi(["function getState(address asset) view returns (address numeraire, uint256 totalTokensOnBondingCurve, address dopplerHook, bytes graduationDopplerHookCalldata, uint8 status, (address currency0, address currency1, uint24 fee, int24 tickSpacing, address hooks) poolKey, int24 farTick)"]);
const UNI_VAULTS = ["0x26d2F7AcB07707034406a0dC458351Bb63C02553", "0xd35E9CA72F64C7F93BE30fad67524323396B36D7"] as Address[];
const ETH_PSEUDO = "0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee";
const TRANSFER = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
const xabi = parseAbi([
  "function collectFees(bytes32 poolId) returns (uint128 fees0, uint128 fees1)",
  "function ownerOf(uint256) view returns (address)",
  "function claim(uint256 tokenId, uint256 minCurrency0Amount, uint256 minCurrency1Amount)",
]);
const quoteKey = (a: string) => (a === "0x0000000000000000000000000000000000000000" || a === ETH_PSEUDO ? WETH.toLowerCase() : a.toLowerCase());

async function allLogsRange(address: string, topics: (string | null)[], a: bigint, b: bigint): Promise<any[]> {
  try { return await retry(() => logClient.request({ method: "eth_getLogs", params: [{ address, topics, fromBlock: `0x${a.toString(16)}`, toBlock: `0x${b.toString(16)}` }] } as any), "logs") as any[]; }
  catch (e) { if (b <= a) throw e; const mid = a + (b - a) / 2n; return [...await allLogsRange(address, topics, a, mid), ...await allLogsRange(address, topics, mid + 1n, b)]; }
}

/** Logs of one address over the whole chain, split when a window returns too many. */
async function allLogs(address: string, topics: (string | null)[], from = 0n): Promise<any[]> {
  const head = await retry(() => client.getBlockNumber(), "head");
  const out: any[] = [];
  const go = async (a: bigint, b: bigint): Promise<void> => {
    try {
      out.push(...await retry(() => logClient.request({ method: "eth_getLogs", params: [{ address, topics, fromBlock: `0x${a.toString(16)}`, toBlock: `0x${b.toString(16)}` }] } as any), "logs") as any[]);
    } catch (e: any) {
      if (b <= a) throw e;
      const mid = a + (b - a) / 2n; await go(a, mid); await go(mid + 1n, b);
    }
  };
  for (let s = from; s <= head; s += 10_000_000n) await go(s, s + 9_999_999n > head ? head : s + 9_999_999n);
  return out;
}

/** Bankr launches on Doppler: collectFees(poolId) is open to anyone and returns what is waiting, so a read-only call per pool totals it. */
export type DopplerState = {
  to: number; pools: { id: `0x${string}`; c0: string; c1: string }[];
  // the fee pass over every pool, resumable too: next pool, running totals, and the UTC day of the last finished pass
  ci?: number; failed?: number; sums?: Record<string, string>; launches?: Record<string, [string, string]>; doneDay?: string;
};
/**
 * With `state`, the pool search resumes where the last run stopped and gives up at `deadline` (returning null),
 * so a schedule with a time limit finishes it over several runs; the caller saves the state between runs.
 */
export async function snapshotDoppler(log: (m: string) => void = () => {}, state?: DopplerState, deadline = Infinity): Promise<LockerSnapshot | null> {
  // Every Doppler launch goes through the Airlock: Create(asset, numeraire indexed, initializer, poolOrHook).
  // Keep the ones made with the Doppler hook initializer, then read each asset's pool key to get its v4 pool id.
  // ~10x fewer logs than scanning every v4 pool Initialize, in 10M-block windows (split when one holds over 10k).
  const head = await retry(() => client.getBlockNumber(), "head");
  const st: DopplerState = state ?? { to: 0, pools: [] };
  const seen = new Set(st.pools.map((p) => p.id));
  for (let s = BigInt(st.to); s <= head; s += 10_000_000n) {
    if (Date.now() > deadline) { log(`Bankr: paused at block ${s}, ${st.pools.length} pools so far`); return null; }
    const e = s + 9_999_999n > head ? head : s + 9_999_999n;
    const created = await allLogsRange(AIRLOCK, [AIRLOCK_CREATE], s, e);
    const assets = created.filter((l) => `0x${l.data.slice(2 + 64 + 24, 2 + 128)}`.toLowerCase() === DOPPLER).map((l) => `0x${l.data.slice(2 + 24, 2 + 64)}` as Address);
    const states = await mc(assets.map((a) => ({ address: DOPPLER as Address, abi: dopplerStateAbi, functionName: "getState", args: [a] })));
    for (const r of states) {
      const k = r?.status === "success" ? (r.result as any)[5] : null;
      if (!k) continue;
      const c0 = String(k.currency0).toLowerCase(), c1 = String(k.currency1).toLowerCase();
      const id = keccak256(encodeAbiParameters([{ type: "address" }, { type: "address" }, { type: "uint24" }, { type: "int24" }, { type: "address" }], [k.currency0, k.currency1, Number(k.fee), Number(k.tickSpacing), k.hooks]));
      if (!seen.has(id)) { seen.add(id); st.pools.push({ id, c0, c1 }); }
    }
    st.to = Number(e) + 1;
    log(`Bankr: blocks to ${e}, ${st.pools.length} pools`);
  }
  const pools = st.pools;
  const day = new Date().toISOString().slice(0, 10);
  if (state && st.doneDay === day) { log(`Bankr: today's fee pass is done (${pools.length} pools)`); return null; }
  log(`Bankr: ${pools.length} Doppler pools, fee pass from ${st.ci ?? 0}`);
  const sums = new Map<string, bigint>(Object.entries(st.sums ?? {}).map(([k, v]) => [k, BigInt(v)]));
  const perLaunch = new Map<string, { quote: string; raw: bigint }>(Object.entries(st.launches ?? {}).map(([k, [q, r]]) => [k, { quote: q, raw: BigInt(r) }]));
  let failed = st.failed ?? 0, ci = st.ci ?? 0;
  const keep = () => {
    st.ci = ci; st.failed = failed;
    st.sums = Object.fromEntries([...sums].map(([k, v]) => [k, v.toString()]));
    st.launches = Object.fromEntries([...perLaunch].map(([k, v]) => [k, [v.quote, v.raw.toString()]]));
  };
  // collectFees runs the pool's fee collection: heavy enough that big batches hit the eth_call gas cap, so 40 a call,
  // in slices of 4,000 pools so a long pass can stop at the deadline and resume in the next run
  while (ci < pools.length) {
    if (Date.now() > deadline) { keep(); log(`Bankr: fee pass paused at ${ci}/${pools.length}`); return null; }
    const slice = pools.slice(ci, ci + 4000);
    const r = await mc(slice.map((p) => ({ address: DOPPLER, abi: xabi, functionName: "collectFees", args: [p.id] })), undefined, 40, 1);
    r.forEach((x, i) => {
      if (x?.status !== "success") { failed++; return; }
      const [f0, f1] = x.result as [bigint, bigint], p = slice[i];
      for (const [cur, other, v] of [[p.c0, p.c1, f0], [p.c1, p.c0, f1]] as [string, string, bigint][]) {
        const q = quoteKey(cur);
        if (!QUOTES.has(q) || v <= 0n) continue;
        sums.set(q, (sums.get(q) ?? 0n) + v);
        const cur2 = perLaunch.get(other);
        if (!cur2 || cur2.quote === q) perLaunch.set(other, { quote: q, raw: (cur2?.raw ?? 0n) + v });
      }
    });
    ci += slice.length;
  }
  const snap = { ...(await finish("", pools.length, pools.length, failed, sums, perLaunch)), slug: "bankr", locker: DOPPLER as Address };
  // the pass is done: start the next one fresh tomorrow
  st.doneDay = day; st.ci = 0; st.failed = 0; st.sums = {}; st.launches = {};
  return snap;
}

/** Uniswap Liquidity Launchpad: each vault NFT's owner can claim; simulate that claim from the owner and count the quote side. */
export type UniState = {
  vi: number; held?: [string, string][]; pos: number; n: number; failed: number; // vault index, its [id, owner] list, next claim
  sums: Record<string, string>; launches: Record<string, [string, string]>;
};
/** With `state`, resumes where the last run stopped and returns null at `deadline`; the caller saves the state. */
export async function snapshotUniVaults(log: (m: string) => void = () => {}, state?: UniState, deadline = Infinity): Promise<LockerSnapshot | null> {
  const st: UniState = state ?? { vi: 0, pos: 0, n: 0, failed: 0, sums: {}, launches: {} };
  const sums = new Map<string, bigint>(Object.entries(st.sums).map(([k, v]) => [k, BigInt(v)]));
  const perLaunch = new Map<string, { quote: string; raw: bigint }>(Object.entries(st.launches).map(([k, [q, r]]) => [k, { quote: q, raw: BigInt(r) }]));
  const keep = () => {
    st.sums = Object.fromEntries([...sums].map(([k, v]) => [k, v.toString()]));
    st.launches = Object.fromEntries([...perLaunch].map(([k, v]) => [k, [v.quote, v.raw.toString()]]));
  };
  for (; st.vi < UNI_VAULTS.length; st.vi++, st.held = undefined, st.pos = 0) {
    const v = UNI_VAULTS[st.vi];
    if (!st.held) {
      const mints = await allLogs(v, [TRANSFER]); // every NFT that ever moved; ownerOf decides who holds it now
      const ids = [...new Set(mints.filter((l) => l.topics.length === 4).map((l) => BigInt(l.topics[3])))];
      const owners = await mc(ids.map((id) => ({ address: v, abi: xabi, functionName: "ownerOf", args: [id] })));
      st.held = ids.flatMap((id, i) => (owners[i]?.status === "success" ? [[id.toString(), String(owners[i].result).toLowerCase()] as [string, string]] : []));
      st.n += st.held.length;
      log(`Uniswap Launchpad: vault ${v.slice(0, 8)} ${ids.length} positions`);
    }
    // simulate the owners' claims 25 at a time (calls in one simulated block are independent claims of different NFTs)
    for (; st.pos < st.held.length; st.pos += 25) {
      if (Date.now() > deadline) { keep(); log(`Uniswap Launchpad: paused at vault ${st.vi} claim ${st.pos}/${st.held.length}`); return null; }
      const chunk = st.held.slice(st.pos, st.pos + 25).map(([id, owner]) => ({ id: BigInt(id), owner }));
      const res: any = await retry(() => client.request({ method: "eth_simulateV1" as any, params: [{ blockStateCalls: [{ calls: chunk.map((h) => ({ from: h.owner, to: v, data: encodeFunctionData({ abi: xabi, functionName: "claim", args: [h.id, 0n, 0n] }) })) }], traceTransfers: true }, "latest"] as any }), "simulate").catch(() => null);
      const calls = res?.[0]?.calls ?? [];
      chunk.forEach((h, k) => {
        const call = calls[k];
        if (!call || call.status !== "0x1") { st.failed++; return; }
        const got = (call.logs ?? []).filter((l: any) => l.topics?.[0] === TRANSFER && l.topics.length === 3 && `0x${l.topics[2].slice(26)}`.toLowerCase() === h.owner);
        const launch = got.map((l: any) => l.address.toLowerCase()).find((a: string) => !QUOTES.has(quoteKey(a))) ?? `${v}:${h.id}`;
        for (const l of got) {
          const q = quoteKey(l.address.toLowerCase()); if (!QUOTES.has(q)) continue;
          const val = BigInt(l.data); if (val <= 0n) continue;
          sums.set(q, (sums.get(q) ?? 0n) + val);
          const c = perLaunch.get(launch); if (!c || c.quote === q) perLaunch.set(launch, { quote: q, raw: (c?.raw ?? 0n) + val });
        }
      });
      if (PAUSE) await sleep(PAUSE * 2);
    }
  }
  keep();
  return { ...(await finish("", st.n, st.n, st.failed, sums, perLaunch)), slug: "uniswap-launchpad", locker: UNI_VAULTS[0] };
}

/** Every snapshot source by display name: the v3 lockers plus Bankr and Uniswap Launchpad. */
export const SNAPSHOTS: Record<string, { key: string; run: (log: (m: string) => void) => Promise<LockerSnapshot> }> = {
  ...Object.fromEntries(Object.entries(LOCKERS).map(([name, l]) => [name, { key: l.key, run: (log: (m: string) => void) => snapshotLocker(name, log) }])),
  Bankr: { key: "bankr", run: (log) => snapshotDoppler(log) as Promise<LockerSnapshot> },
  "Uniswap Launchpad": { key: "uniswap-launchpad", run: (log) => snapshotUniVaults(log) as Promise<LockerSnapshot> },
};
