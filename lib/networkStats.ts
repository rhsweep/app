import lpLocked from "./data/lp-locked.json";
// Unclaimed creator fees across Robinhood Chain launchpads, read straight from the contracts that hold them.
// Counted: money already sitting in a fee escrow, fee-share or locker contract, waiting for its creator.
// Not counted here: fees still inside locked Uniswap positions (Klik, Bankr, LaunchHood, RobinFun, Noxa, WINR,
// Uniswap Launchpad) — those are found per wallet by the scan, because totalling ~70k positions needs an indexer.
import { erc20Abi, formatEther, formatUnits, parseAbi, parseAbiItem, toEventSelector, type Address } from "viem";
import { asBackground, head, logsAll, reads } from "./scanner/chain";
import { MULTICALL3, USDG, WETH } from "./scanner/config";
import { prices } from "./scanner/prices";
import quoteTokens from "./scanner/data/pons-quote-tokens.json";
import { escrowStats } from "./stats";
import { apestorePositions, clankerPositions, dyorPositions, flapPositions, klikPositions, realfunPositions } from "./positionFees";

export type Top = { token: string; symbol?: string; usd: number };
export type Source = { slug: string; name: string; usd: number; eth: number; note: string; top?: Top[] };
export type Network = { usd: number; sources: Source[]; missed: string[]; inPositions: string[]; at: string; history?: { d: string; usd: number }[] };

const ZERO_ADDR = "0x0000000000000000000000000000000000000000" as Address;
const mc = parseAbi(["function getEthBalance(address) view returns (uint256)"]);
const HOODFUN = ["0x5fcc1df0dc020cf454e742e9a8ae2554c37a452c", "0x6a63d96ef77ae569fcb85934cf1bd1ec7fe9b33d"] as Address[];
const HOOD_CREATED = toEventSelector(parseAbiItem("event TokenCreated(address indexed token, address indexed creator, string name, string symbol, string metadataURI, uint256 virtualEth, uint256 virtualTokens, uint256 curveSupply)"));
const hoodAbi = parseAbi(["function creatorFees(address token) view returns (uint256)"]);
const BAGS_FACTORY = "0xe8Cc4431adF8b5A847C113EF0c6af9043219Cb37" as Address;
const BAGS_CREATED = toEventSelector(parseAbiItem("event TokenCreated(address indexed token, address indexed curve, address indexed creator, address feeShare, address partner, bytes32 poolId, string name, string symbol, string metadataURI)"));
const TRENCH_SPLITTER = "0x74a40b65320c717F0ECF74f68CcB910edCd08e22" as Address;
const O1_ESCROWS = ["0xc5444b417a04a7E1b9C1E327c7D499803c14E5EF", "0x1Dede99A17e1C7775541d73B675470Ba4BeE0318", "0x4Bf2F5636778ce67C545fD26de46CFe5402d0152"] as Address[];
const CC0_LOCKERS = ["0x343d77D94A119D5cEA495aeE8336A3a7Aa5CD385"] as Address[];
const FEE_HOOK = "0xd4ecfa747b1fb2c9195dba71a3f8033cf70e6088" as Address;
const SAFEHOOD = "0x8E0b175a36ee0854Cc2dC7AeC4B3f90857A059ca" as Address;
const CLANKER_FEE_LOCKER = "0x88db2340be5991b2b5fca2baee39b5ce048cd70c" as Address;
const BOTTOM_ROUTER = "0x269a728af4c5b4b7231ac198a9ce86bc4011519f" as Address;
const bottomAbi = parseAbi(["function protocolBalance(address) view returns (uint256)"]);

const QUOTES = quoteTokens.map((q) => ({ t: q.address.toLowerCase() as Address, d: q.decimals }));
const DEC = new Map<string, number>([[WETH.toLowerCase(), 18], [USDG.toLowerCase(), 6], ...QUOTES.map((q) => [q.t, q.d] as [string, number])]);

/** Native ETH plus token balances held by `holders`, summed per token. */
async function holdings(holders: Address[], tokens: Address[], strict = true): Promise<Map<string, bigint>> {
  const [eth, bal] = await Promise.all([
    reads<bigint>(holders.map((h) => ({ address: MULTICALL3, abi: mc, functionName: "getEthBalance", args: [h] }))),
    reads<bigint>(holders.flatMap((h) => tokens.map((t) => ({ address: t, abi: erc20Abi, functionName: "balanceOf", args: [h] })))),
  ]);
  if (strict && (eth.some((x) => x == null) || bal.some((x) => x == null))) throw new Error("balance read failed");
  const out = new Map<string, bigint>([["eth", eth.reduce((s: bigint, x) => s + (x ?? 0n), 0n)]]);
  holders.forEach((_, hi) => tokens.forEach((t, ti) => out.set(t.toLowerCase(), (out.get(t.toLowerCase()) ?? 0n) + (bal[hi * tokens.length + ti] ?? 0n))));
  return out;
}

async function value(h: Map<string, bigint>): Promise<{ usd: number; eth: number }> {
  const toks = [...h].filter(([k, v]) => k !== "eth" && v > 0n).map(([k]) => k as Address);
  const px = await prices([WETH, ...toks]);
  const ethUsd = px.get(WETH.toLowerCase())?.usd ?? 0;
  let usd = 0, eth = 0;
  for (const [k, v] of h) {
    if (v === 0n) continue;
    if (k === "eth" || k === WETH.toLowerCase()) { const n = Number(formatEther(v)); eth += n; usd += n * ethUsd; continue; }
    const p = px.get(k)?.usd;
    if (p) usd += Number(formatUnits(v, DEC.get(k) ?? 18)) * p;
  }
  return { usd, eth };
}

// Launch lists only grow, so keep them per server instance and read just the new blocks next time.
// A slow first read keeps running after a timeout and is ready for the next request.
const seen = new Map<string, { to: bigint; items: Set<Address>; busy?: Promise<void> }>();
async function launches(addr: Address, topic: `0x${string}`, pick: (l: any) => Address): Promise<Address[]> {
  const k = `${addr}:${topic}`;
  let e = seen.get(k);
  if (!e) { e = { to: -1n, items: new Set() }; seen.set(k, e); }
  if (!e.busy) {
    const entry = e;
    entry.busy = (async () => {
      const to = await head();
      const logs = await logsAll([topic], addr, entry.to + 1n > 0n ? entry.to + 1n : 0n);
      for (const l of logs) entry.items.add(pick(l));
      entry.to = to;
    })().finally(() => { entry.busy = undefined; });
  }
  await e.busy;
  return [...e.items];
}

/** The launches with the most waiting, by raw ETH amount (tokens only, never wallets). */
async function topByWei(perToken: Map<string, bigint>, n = 8): Promise<Top[]> {
  const best = [...perToken].filter(([, v]) => v > 0n).sort((a, b) => (b[1] > a[1] ? 1 : b[1] < a[1] ? -1 : 0)).slice(0, n);
  if (!best.length) return [];
  const [px, syms] = await Promise.all([prices([WETH]), reads<string>(best.map(([t]) => ({ address: t as Address, abi: erc20Abi, functionName: "symbol" })))]);
  const ethUsd = px.get(WETH.toLowerCase())?.usd ?? 0;
  return best.map(([t, v], i) => ({ token: t, symbol: syms[i] ? String(syms[i]).slice(0, 24) : undefined, usd: Math.round(Number(formatEther(v)) * ethUsd) })).filter((x) => x.usd >= 1);
}

const within = <T,>(p: Promise<T>, ms: number) => Promise.race([p, new Promise<never>((_, r) => setTimeout(() => r(new Error("timeout")), ms))]);

const SOURCES: { slug: string; name: string; note: string; read: () => Promise<{ usd: number; eth: number; top?: Top[] }> }[] = [
  { slug: "pons", name: "Pons", note: "V2 and V3 fee escrows", read: async () => { const s = await escrowStats(); return { usd: s.usd, eth: s.eth }; } },
  { slug: "hood-fun", name: "hood.fun", note: "creator fees per token", read: async () => {
    let wei = 0n;
    const per = new Map<string, bigint>();
    for (const lp of HOODFUN) {
      const toks = await launches(lp, HOOD_CREATED, (l) => `0x${l.topics[1]!.slice(26)}` as Address);
      const f = await reads<bigint>(toks.map((t) => ({ address: lp, abi: hoodAbi, functionName: "creatorFees", args: [t] })));
      if (f.some((x) => x == null)) throw new Error("hood.fun read failed");
      toks.forEach((t, i) => { const v = f[i] ?? 0n; wei += v; per.set(t.toLowerCase(), (per.get(t.toLowerCase()) ?? 0n) + v); });
    }
    return { ...(await value(new Map([["eth", wei]]))), top: await topByWei(per).catch(() => []) };
  } },
  { slug: "bags", name: "Bags", note: "WETH in fee-share contracts", read: async () => {
    // each launch has its own fee-share contract: TokenCreated(token indexed, ..., feeShare in data)
    const pairs = await launches(BAGS_FACTORY, BAGS_CREATED, (l) => `${l.data.slice(26, 66)}:${l.topics[1]!.slice(26)}` as Address);
    const shares = pairs.map((p) => `0x${p.split(":")[0]}` as Address), tokens = pairs.map((p) => `0x${p.split(":")[1]}`);
    const bal = await reads<bigint>(shares.map((h) => ({ address: WETH, abi: erc20Abi, functionName: "balanceOf", args: [h] })));
    if (bal.some((x) => x == null)) throw new Error("bags read failed");
    const per = new Map<string, bigint>(); let wei = 0n;
    bal.forEach((b, i) => { wei += b ?? 0n; per.set(tokens[i].toLowerCase(), (per.get(tokens[i].toLowerCase()) ?? 0n) + (b ?? 0n)); });
    return { ...(await value(new Map([[WETH.toLowerCase(), wei]]))), top: await topByWei(per).catch(() => []) };
  } },
  { slug: "trench", name: "Trench", note: "fee splitter", read: async () => value(await holdings([TRENCH_SPLITTER], [WETH, USDG])) },
  { slug: "o1-exchange", name: "o1 Exchange", note: "fee escrows", read: async () => value(await holdings(O1_ESCROWS, [WETH, USDG, ...QUOTES.map((q) => q.t)], false)) },
  { slug: "cc0-company", name: "cc0.company", note: "fee locker", read: async () => value(await holdings(CC0_LOCKERS, [WETH, USDG])) },
  { slug: "launchpad-fee-hook", name: "Fee-hook pools", note: "fee hook", read: async () => value(await holdings([FEE_HOOK], [WETH, USDG])) },
  { slug: "safehood", name: "Safehood", note: "pending payouts", read: async () => value(await holdings([SAFEHOOD], [WETH, USDG])) },
  { slug: "clanker", name: "Clanker", note: "fee locker", read: async () => value(await holdings([CLANKER_FEE_LOCKER], [WETH, USDG])) },
  { slug: "bottom-fun", name: "Bottom.fun", note: "creator and referrer balances", read: async () => {
    // the fee router also holds the protocol's share: leave it out
    const h = await holdings([BOTTOM_ROUTER], [WETH, USDG]);
    const [pe, pw, pu] = await reads<bigint>([ZERO_ADDR, WETH, USDG].map((c) => ({ address: BOTTOM_ROUTER, abi: bottomAbi, functionName: "protocolBalance", args: [c] })));
    const sub = (k: string, v: bigint | null) => h.set(k, (h.get(k) ?? 0n) - (v ?? 0n) > 0n ? (h.get(k) ?? 0n) - (v ?? 0n) : 0n);
    sub("eth", pe); sub(WETH.toLowerCase(), pw); sub(USDG.toLowerCase(), pu);
    return value(h);
  } },
  { slug: "clanker", name: "Clanker", note: "fees in LP positions, live", read: clankerPositions },
  { slug: "dyor-fun", name: "DYOR.fun", note: "fees in LP positions, live", read: dyorPositions },
  { slug: "realfun", name: "RealFun", note: "fees in LP positions, live", read: realfunPositions },
  { slug: "flap", name: "Flap", note: "fees in LP positions, live", read: flapPositions },
  { slug: "klik", name: "Klik", note: "fees in LP positions, live", read: klikPositions },
  { slug: "apestore", name: "ApeStore", note: "fees in LP positions, live", read: apestorePositions },
];
// Fees inside locker-held Uniswap v3 positions: too many positions to read live on the public RPC,
// so they come from an offline snapshot (scripts/lp-snapshot.mts → lib/data/lp-locked.json).
type Locked = { slug: string; usd: number; at: string; top?: { token: string; symbol?: string; usd: number }[] };
const BUNDLED = ((lpLocked as any).lockers ?? {}) as Record<string, Locked>;
let lpMemo: { at: number; v: Record<string, Locked> } | null = null;
/** Latest locker snapshots: the daily schedule's copies in Vercel Blob when present, else the one bundled with the build. */
export async function lockedLp(): Promise<Record<string, Locked>> {
  if (lpMemo && Date.now() - lpMemo.at < 30 * 60_000) return lpMemo.v;
  const v: Record<string, Locked> = { ...BUNDLED };
  try {
    if (process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID) {
      const { get, list } = await import("@vercel/blob");
      const { blobs } = await list({ prefix: "lp-locked/" });
      const read = async (p: string) => {
        for (const access of ["private", "public"] as const) {
          const r = await get(p, { access, useCache: false }).catch(() => null);
          if (r && r.statusCode === 200 && r.stream) return JSON.parse(await new Response(r.stream).text());
        }
        return null;
      };
      const got = await Promise.all(blobs.map((b) => read(b.pathname).catch(() => null)));
      for (const g of got) if (g?.name && typeof g.usd === "number" && (!v[g.name] || g.at > v[g.name].at)) v[g.name] = g;
    }
  } catch { /* keep the bundled snapshot */ }
  lpMemo = { at: Date.now(), v };
  return v;
}
const lpSources = (all: Record<string, Locked>): Source[] => Object.entries(all).filter(([, v]) => v.usd >= 100).map(([name, v]) => ({
  slug: v.slug, name: name === "Bankr" ? "Bankr and Long.xyz" : name === "Uniswap Launchpad" ? "Pools.trade" : name, usd: v.usd, eth: 0, top: v.top,
  note: `fees in locked LP positions, ${new Date(v.at).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })} snapshot`,
}));
export const IN_POSITIONS = ["Bankr", "LaunchHood", "RobinFun", "Noxa", "WINR", "Uniswap Launchpad"].filter((n) => !(n in BUNDLED));

let memo: { at: number; v: Network } | null = null;

let inflight: Promise<Network> | null = null;
/** One computation at a time per instance: concurrent cold requests share it instead of each hitting the RPC. */
export function networkStats(): Promise<Network> {
  if (memo && Date.now() - memo.at < 30 * 60_000) return Promise.resolve(memo.v);
  inflight ??= asBackground(compute).finally(() => { inflight = null; });
  return inflight;
}

async function compute(): Promise<Network> {
  const got = await Promise.all(SOURCES.map(async (s) => {
    try { const r = await within(s.read(), 240_000); return { slug: s.slug, name: s.name, note: s.note, ...r }; }
    catch { return null; }
  }));
  const lp = await lockedLp();
  const sources = [...got.filter((s): s is Source => !!s && s.usd >= 1), ...lpSources(lp)].sort((a, b) => b.usd - a.usd);
  const missed = SOURCES.filter((s) => !got.find((g) => g?.slug === s.slug)).map((s) => s.name);
  const v: Network = { usd: sources.reduce((t, s) => t + s.usd, 0), sources, missed, inPositions: IN_POSITIONS.filter((n) => !(n in lp)), at: new Date().toISOString() };
  memo = { at: missed.length ? Date.now() - 25 * 60_000 : Date.now(), v }; // partial results are kept for 5 minutes
  return v;
}
