// Low-level reads: one RPC client, Multicall3 batches, and eth_getLogs over the whole chain in windows.
//
// Public RPC limits (measured Dec 2026):
//  - eth_getLogs WITH an address filter: up to 10,000,000 blocks per call
//  - eth_getLogs WITHOUT an address filter: only 30,000 blocks per call (whole chain ≈ 4,700 calls — too many)
//  - a call fails above 10,000 results; 429 "rate limit, resets in 60 s" when pushed
// With ALCHEMY_KEY set we use Alchemy, which accepts any range as long as the result stays under 10k logs.
import { AsyncLocalStorage } from "node:async_hooks";
import { createPublicClient, fallback, http, type Abi, type Address, type Hex, type Log } from "viem";
import { ALCHEMY_KEY, ALCHEMY_LOGS, CHAIN_ID, L1_RPC_URL, LOG_WINDOW, LOGS_RPC_URL, MULTICALL3, RPC_URL } from "./config";

const robinhood = {
  id: CHAIN_ID, name: "Robinhood Chain", nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: { default: { http: [RPC_URL] } },
  contracts: { multicall3: { address: MULTICALL3 } },
} as const;

const PUBLIC_RPC = "https://rpc.mainnet.chain.robinhood.com";
// Alchemy first; when it answers 429 (free plan, busy scan) the same request goes to the public RPC instead of waiting.
export const client = createPublicClient({
  chain: robinhood,
  transport: RPC_URL === PUBLIC_RPC
    ? http(RPC_URL, { retryCount: 0, timeout: 45_000 })
    : fallback([http(RPC_URL, { retryCount: 0, timeout: 45_000 }), http(PUBLIC_RPC, { retryCount: 0, timeout: 45_000 })], { rank: false, retryCount: 0 }),
  batch: { multicall: false },
});
const logClient = LOGS_RPC_URL === RPC_URL ? client : createPublicClient({ chain: robinhood, transport: http(LOGS_RPC_URL, { retryCount: 0, timeout: 45_000 }) });
export const l1 = createPublicClient({ transport: http(L1_RPC_URL, { retryCount: 2, timeout: 20_000 }) });

// ---- gates: limited concurrency + patient backoff on 429, one per endpoint (a busy public RPC must not stall Alchemy reads) ----
const MAX_INFLIGHT = Number(process.env.RH_RPC_CONCURRENCY || (ALCHEMY_KEY ? 8 : 2));
type Gate = { max: number; inflight: number; waiters: (() => void)[]; coolUntil: number };
const mainGate: Gate = { max: MAX_INFLIGHT, inflight: 0, waiters: [], coolUntil: 0 };
const logGate: Gate = LOGS_RPC_URL === RPC_URL ? mainGate : { max: Number(process.env.RH_LOG_CONCURRENCY || 6), inflight: 0, waiters: [], coolUntil: 0 };
async function gate<T>(g: Gate, fn: () => Promise<T>): Promise<T> {
  while (g.inflight >= g.max) await new Promise<void>((r) => g.waiters.push(r));
  g.inflight++;
  try {
    const wait = g.coolUntil - Date.now();
    if (wait > 0) await sleep(wait);
    return await fn();
  } finally { g.inflight--; g.waiters.shift()?.(); }
}
const isRateLimit = (e: any) => /429|rate limit|too many requests/i.test(`${e?.status} ${e?.details} ${e?.message}`);

export const rpcStats = { calls: 0, limited: 0, timeouts: 0, errors: 0, slowest: 0 };
export async function withRetry<T>(fn: () => Promise<T>, tries = 5, g: Gate = mainGate): Promise<T> {
  let last: unknown;
  for (let i = 0; i < tries; i++) {
    const t0 = Date.now();
    try { rpcStats.calls++; const r = await gate(g, fn); rpcStats.slowest = Math.max(rpcStats.slowest, Date.now() - t0); return r; } catch (e) {
      last = e;
      // both endpoints busy: pause this gate briefly (it was 8s+, which stalled whole scans)
      if (isRateLimit(e)) { rpcStats.limited++; g.coolUntil = Date.now() + Math.min(20_000, 1_500 * 2 ** i); continue; }
      if (/timeout|took too long/i.test(String((e as any)?.message))) rpcStats.timeouts++; else rpcStats.errors++;
      // a revert is an answer, not a hiccup: retrying it only doubles the calls (and trips the rate limit)
      if (/revert/i.test(String((e as any)?.message)) || (i >= 1 && !/timeout|fetch failed|ECONN|socket|network/i.test(String((e as any)?.message)))) throw e;
      await sleep(600 * 2 ** i);
    }
  }
  throw last;
}
const withLogRetry = <T,>(fn: () => Promise<T>) => withRetry(fn, 5, logGate);
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export type Call = { address: Address; abi: Abi; functionName: string; args?: readonly unknown[] };

/** Many view calls through Multicall3; a failed call comes back as null, never throws. */
export async function reads<T = unknown>(calls: Call[], chunk = 400): Promise<(T | null)[]> {
  const parts: Call[][] = [];
  for (let i = 0; i < calls.length; i += chunk) parts.push(calls.slice(i, i + chunk));
  const res = await pool(parts, MAX_INFLIGHT, (part) => withRetry(() => client.multicall({ contracts: part as any, allowFailure: true })));
  const out = res.flat().map((r: any) => (r.status === "success" ? (r.result as T) : null));
  // A big batch can run out of the node's eth_call gas cap part way, failing every call after that point.
  // Read the failed ones again once, in small batches, so a busy node can't silently drop balances.
  const miss = out.map((v, i) => (v == null ? i : -1)).filter((i) => i >= 0);
  if (miss.length && chunk > 60 && miss.length <= 3000) {
    const again = await reads<T>(miss.map((i) => calls[i]), 60).catch(() => null);
    if (again) miss.forEach((i, k) => { if (again[k] != null) out[i] = again[k]; });
  }
  return out;
}

let headCache: { at: number; block: bigint } | null = null;
export async function head(): Promise<bigint> {
  if (headCache && Date.now() - headCache.at < 5_000) return headCache.block;
  const block = await withRetry(() => client.getBlockNumber());
  headCache = { at: Date.now(), block };
  return block;
}

type Topics = (Hex | null)[];

/**
 * All logs matching `topics` from `from` to head. Needs an address filter on the public RPC
 * (10M-block windows); without one it only runs when ALCHEMY_KEY is set.
 */
export async function logsAll(topics: Topics, address?: Address | Address[], from = 0n): Promise<Log[]> {
  // Blockscout's indexed log search answers a whole-chain query in one call; the public RPC needs ~15 windows and
  // rate-limits after a handful of calls. Fall back to RPC windows if Blockscout is down or the result is large.
  if (address && !Array.isArray(address) && !ALCHEMY_LOGS) {
    const viaIndex = await blockscoutLogs(topics, address, from);
    if (viaIndex) return viaIndex;
  }
  return logsRpc(topics, address, from);
}

/** Same as logsAll but always over the RPC (10M-block windows), skipping the explorer index.
 *  (Merging several searches into one query does not help: the public RPC then allows only 100k blocks per call.) */
export async function logsRpc(topics: Topics, address?: Address | Address[], from = 0n): Promise<Log[]> {
  return logsRpcOne(topics, address, from);
}

async function logsRpcOne(topics: Topics, address?: Address | Address[], from = 0n): Promise<Log[]> {
  logStats.rpc++;
  if (!address && !ALCHEMY_LOGS) throw new Error("needs an RPC that takes wide address-less log queries (ALCHEMY_LOGS=1)");
  const to = await head();
  // start at the contract's first log (found once per server instance), not at block 0
  if (address && !Array.isArray(address)) from = from > 0n ? from : await firstLogBlock(address);
  if (from > to) return [];
  // Alchemy takes any range (up to 10k results, split below if more); the public RPC takes 10M blocks per call
  const step = ALCHEMY_LOGS ? to - from + 1n : LOG_WINDOW;
  const windows: [bigint, bigint][] = [];
  for (let s = from; s <= to; s += step) windows.push([s, s + step - 1n > to ? to : s + step - 1n]);
  const results = await pool(windows, logGate.max, ([a, b]) => logsRange(topics, address, a, b));
  return results.flat();
}

// The public explorer sits behind a bot check that blocks server IPs, so production uses Blockscout's keyed API.
// Several keys may be given, comma-separated: when one runs out of daily credits the next one is used.
const BLOCKSCOUT_KEYS = (process.env.BLOCKSCOUT_API_KEY || "").split(",").map((k) => k.trim()).filter(Boolean);
const keyEmptyUntil = new Map<string, number>();
const nextUtcMidnight = () => { const d = new Date(); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1); };
const BLOCKSCOUT = process.env.RH_BLOCKSCOUT_API || (BLOCKSCOUT_KEYS.length ? "https://api.blockscout.com/4663/api" : "https://robinhoodchain.blockscout.com/api");
let indexFails = 0, indexOffUntil = 0;
export const logStats = { index: 0, rpc: 0, indexErrors: 0 };
const indexGate: Gate = { max: 4 * Math.max(1, BLOCKSCOUT_KEYS.length), inflight: 0, waiters: [], coolUntil: 0 }; // responses take ~1s, so more in flight than the per-second pace
// The keyed API allows 5 requests a second per key; space request starts to stay under that.
let nextIndexSlot = 0;
async function indexSlot() {
  const gap = Math.ceil(1000 / (4 * Math.max(1, BLOCKSCOUT_KEYS.length)));
  const now = Date.now(), at = Math.max(now, nextIndexSlot);
  nextIndexSlot = at + gap;
  if (at > now) await new Promise((r) => setTimeout(r, at - now));
}
/** One call to Blockscout's Etherscan-style API, paced under the rate limit and rotating keys. Throws on failure. */
export const indexReady = () => BLOCKSCOUT_KEYS.length > 0 && Date.now() >= indexOffUntil;
// Explorer answers are shared across server instances for a while (Vercel Runtime Cache): a wallet scanned again,
// or a lookup two modules both need, costs no API credits. Empty answers keep longer than answers with results.
let runtimeCache: any = null;
async function sharedCache() {
  if (runtimeCache !== null) return runtimeCache;
  try { const { getCache } = await import("@vercel/functions"); runtimeCache = getCache({ namespace: "rhsweep-index" }); }
  catch { runtimeCache = false; }
  return runtimeCache;
}
// Background work (network totals, snapshots) shares the explorer keys with wallet scans. It gets a daily allowance of
// calls, counted across instances in the shared cache, and falls back to the RPC once it is used up, so scans keep
// the rest. 1 call ≈ 20 credits; the free plan gives 100K credits a day per key.
const background = new AsyncLocalStorage<boolean>();
const BG_CALLS_PER_DAY = 1500;
const bgLocal = new Map<string, number>();
/** Runs `fn` as background work: its explorer calls count against the background allowance. */
export const asBackground = <T,>(fn: () => Promise<T>) => background.run(true, fn);
async function backgroundAllowed(): Promise<boolean> {
  if (!background.getStore()) return true;
  const day = new Date().toISOString().slice(0, 10), key = `bg-calls:${day}`;
  const rc = await sharedCache();
  const shared = rc ? Number((await rc.get(key).catch(() => 0)) ?? 0) : 0;
  const used = Math.max(shared, bgLocal.get(day) ?? 0);
  if (used >= BG_CALLS_PER_DAY) return false;
  bgLocal.set(day, used + 1);
  if (rc) void rc.set(key, used + 1, { ttl: 2 * 86400, name: "" }).catch(() => {});
  return true;
}

export async function blockscoutRaw(q: URLSearchParams): Promise<any> {
  const key = [...q].filter(([k]) => k !== "apikey").map(([k, v]) => `${k}=${v}`).join("&");
  const rc = await sharedCache();
  if (rc) { const hit = await rc.get(key).catch(() => null); if (hit) return hit; }
  if (!(await backgroundAllowed())) throw new Error("background allowance used up");
  const body = await blockscoutFetch(q);
  const empty = !Array.isArray(body?.result) || body.result.length === 0;
  if (rc && (Array.isArray(body?.result) || /no (logs|records|transactions) found/i.test(String(body?.message)))) {
    void rc.set(key, body, { ttl: empty ? 1800 : 600, name: "" }).catch(() => {});
  }
  return body;
}
async function blockscoutFetch(q: URLSearchParams): Promise<any> {
  return gate(indexGate, async () => {
    for (let attempt = 0, busy = 0; ; attempt++) {
      const live = BLOCKSCOUT_KEYS.filter((k) => (keyEmptyUntil.get(k) ?? 0) < Date.now());
      const key = live[(attempt + busy) % Math.max(1, live.length)];
      if (BLOCKSCOUT_KEYS.length && !key) throw new Error("blockscout 402: every key is out of credits");
      if (key) q.set("apikey", key);
      await indexSlot();
      const r = await fetch(`${BLOCKSCOUT}?${q}`, { signal: AbortSignal.timeout(20_000), headers: { accept: "application/json", "user-agent": "RHSweep/1.0 (+https://rhsweep.com)" } });
      if (r.status === 429 && busy < 4) { busy++; attempt--; await new Promise((res) => setTimeout(res, 600 * busy)); continue; }
      if (r.status === 402 && key && attempt < BLOCKSCOUT_KEYS.length) { keyEmptyUntil.set(key, nextUtcMidnight()); continue; }
      if (!r.ok) throw new Error(`blockscout ${r.status}: ${(await r.text().catch(() => "")).slice(0, 120)}`);
      return r.json();
    }
  });
}

export type WalletTx = { hash: Hex; to: string; input: string };
const txMemo = new Map<string, { at: number; p: Promise<WalletTx[] | null> }>();
/** The wallet's own transactions, newest first (up to `max`), shared by the scan's modules for a minute. Null if the index is unavailable. */
export function walletTxs(wallet: Address, max = 5000): Promise<WalletTx[] | null> {
  const k = wallet.toLowerCase(), hit = txMemo.get(k);
  if (hit && Date.now() - hit.at < 60_000) return hit.p;
  const p = fetchWalletTxs(wallet, max);
  txMemo.set(k, { at: Date.now(), p });
  if (txMemo.size > 200) txMemo.delete(txMemo.keys().next().value!);
  return p;
}
async function fetchWalletTxs(wallet: Address, max: number): Promise<WalletTx[] | null> {
  if (!indexReady()) return null;
  const out: WalletTx[] = [];
  try {
    const page = (n: number) => blockscoutRaw(new URLSearchParams({ module: "account", action: "txlist", address: wallet, sort: "desc", page: String(n), offset: "1000" }))
      .then((b) => (Array.isArray(b?.result) ? b.result : []));
    // first page alone (most wallets fit in it); busy wallets get the rest of the pages together
    const first = await page(1);
    const rest = first.length < 1000 ? [] : await Promise.all(Array.from({ length: Math.ceil(max / 1000) - 1 }, (_, i) => page(i + 2)));
    for (const list of [first, ...rest]) for (const t of list) if (String(t.from).toLowerCase() === wallet.toLowerCase()) out.push({ hash: t.hash as Hex, to: String(t.to ?? "").toLowerCase(), input: String(t.input ?? "0x") });
    return out;
  } catch (e: any) {
    console.error(`blockscout txlist failed: ${String(e?.message || e).slice(0, 160)}`);
    return null;
  }
}

const receiptMemo = new Map<string, Promise<any>>();
/** A transaction receipt, fetched once per server instance (receipts never change). */
function receipt(h: Hex) {
  if (!receiptMemo.has(h)) {
    receiptMemo.set(h, withRetry(() => client.getTransactionReceipt({ hash: h })).catch(() => { receiptMemo.delete(h); return null; }));
    if (receiptMemo.size > 20000) receiptMemo.delete(receiptMemo.keys().next().value!);
  }
  return receiptMemo.get(h)!;
}

/** All logs of the wallet's own transactions sent to any of `entries` (launch contracts, routers), or matching `pick`. Null if the index is unavailable. */
export async function ownTxLogs(wallet: Address, entries: Address[], pick?: (t: WalletTx) => boolean): Promise<Log[] | null> {
  const txs = await walletTxs(wallet);
  if (!txs) return null;
  const set = new Set(entries.map((c) => c.toLowerCase()));
  // newest 120 matching transactions: receipts are the heavy part of a scan for very busy wallets
  const hashes = [...new Set(txs.filter((t) => set.has(t.to) || (pick?.(t) ?? false)).map((t) => t.hash))].slice(0, 120);
  const receipts = await pool(hashes, 6, (h) => receipt(h));
  return receipts.flatMap((r) => r?.logs ?? []) as Log[];
}

/** Token contracts that only ever reached the wallet in transactions someone else sent: airdropped, never bought or
 *  claimed. Null if the explorer index is unavailable. */
export async function airdroppedTokens(wallet: Address): Promise<Set<string> | null> {
  if (!indexReady()) return null;
  try {
    const [own, ...pages] = await Promise.all([
      walletTxs(wallet),
      ...[1, 2, 3].map((n) => blockscoutRaw(new URLSearchParams({ module: "account", action: "tokentx", address: wallet, sort: "desc", page: String(n), offset: "1000" })).then((b) => (Array.isArray(b?.result) ? b.result : [])).catch(() => [])),
    ]);
    if (!own) return null;
    const mine = new Set(own.map((t) => t.hash.toLowerCase()));
    const me = wallet.toLowerCase();
    const bought = new Set<string>(), gifted = new Set<string>();
    for (const t of pages.flat()) {
      if (String(t.to).toLowerCase() !== me) continue;
      const c = String(t.contractAddress).toLowerCase();
      (mine.has(String(t.hash).toLowerCase()) ? bought : gifted).add(c);
    }
    return new Set([...gifted].filter((c) => !bought.has(c)));
  } catch { return null; }
}

/** Logs of `topic0` emitted by `contracts` in the wallet's own transactions to those contracts. Null if the index is unavailable. */
export async function logsFromOwnTxs(wallet: Address, contracts: Address[], topic0: Hex): Promise<Log[] | null> {
  const logs = await ownTxLogs(wallet, contracts);
  if (!logs) return null;
  const set = new Set(contracts.map((c) => c.toLowerCase()));
  return logs.filter((l) => set.has(l.address.toLowerCase()) && l.topics[0]?.toLowerCase() === topic0.toLowerCase());
}

/** Every log of one event from one contract since `from`, paged through the explorer index by block (1000 per call). */
export async function indexLogsPaged(address: Address, topic0: Hex, from = 0n, maxCalls = 200): Promise<Log[] | null> {
  if (!indexReady()) return null;
  const out: Log[] = [], seen = new Set<string>();
  try {
    for (let i = 0; i < maxCalls; i++) {
      const body = await blockscoutRaw(new URLSearchParams({ module: "logs", action: "getLogs", fromBlock: from.toString(), toBlock: "latest", address, topic0: topic0.toLowerCase() }));
      const list = Array.isArray(body?.result) ? body.result : [];
      let added = 0;
      for (const l of list) {
        const k = `${l.transactionHash}:${l.logIndex}`;
        if (seen.has(k)) continue;
        seen.add(k); added++;
        out.push({ address, topics: (l.topics ?? []).filter((t: any) => t), data: l.data ?? "0x", blockNumber: BigInt(l.blockNumber), transactionHash: l.transactionHash, logIndex: Number(BigInt(l.logIndex ?? 0)) } as any);
      }
      if (list.length < 1000) return out;
      const last = BigInt(list[list.length - 1].blockNumber);
      if (!added || last === from) return null; // one block holds more than a page
      from = last;
    }
    return null;
  } catch (e: any) {
    console.error(`blockscout paged logs failed: ${String(e?.message || e).slice(0, 160)}`);
    return null;
  }
}

/** Token ids of `contract` NFTs ever sent to the wallet, from the explorer's per-address index. Null if unavailable. */
const nftMemo = new Map<string, { at: number; p: Promise<Map<string, Set<bigint>> | null> }>();
/** Every NFT the wallet has received, by contract (one explorer lookup shared by all modules). Null if unavailable. */
export function nftsReceived(wallet: Address): Promise<Map<string, Set<bigint>> | null> {
  const k = wallet.toLowerCase(), hit = nftMemo.get(k);
  if (hit && Date.now() - hit.at < 60_000) return hit.p;
  const p = (async () => {
    if (!indexReady()) return null;
    try {
      const out = new Map<string, Set<bigint>>();
      const page = (n: number) => blockscoutRaw(new URLSearchParams({ module: "account", action: "tokennfttx", address: wallet, sort: "desc", page: String(n), offset: "1000" }))
        .then((b) => (Array.isArray(b?.result) ? b.result : []));
      const first = await page(1);
      const rest = first.length < 1000 ? [] : await Promise.all([2, 3, 4, 5].map(page));
      for (const list of [first, ...rest]) for (const t of list) {
        if (String(t.to).toLowerCase() !== k || t.tokenID == null) continue;
        const c = String(t.contractAddress).toLowerCase();
        if (!out.has(c)) out.set(c, new Set());
        out.get(c)!.add(BigInt(t.tokenID));
      }
      return out;
    } catch (e: any) {
      console.error(`blockscout tokennfttx failed: ${String(e?.message || e).slice(0, 160)}`);
      return null;
    }
  })();
  nftMemo.set(k, { at: Date.now(), p });
  if (nftMemo.size > 200) nftMemo.delete(nftMemo.keys().next().value!);
  return p;
}
/** Token ids of `contract` NFTs ever sent to the wallet. Null if the index is unavailable. */
export async function nftIdsReceived(wallet: Address, contract: Address): Promise<bigint[] | null> {
  const all = await nftsReceived(wallet);
  return all ? [...(all.get(contract.toLowerCase()) ?? [])] : null;
}

/** Whole-range logs for one address from Blockscout's Etherscan-style API; null means "use the RPC instead". */
async function blockscoutLogs(topics: Topics, address: Address, from: bigint): Promise<Log[] | null> {
  if (Date.now() < indexOffUntil) return null;
  if ((topics as any[]).some((t) => Array.isArray(t))) return null;
  const q = new URLSearchParams({ module: "logs", action: "getLogs", fromBlock: from.toString(), toBlock: "latest", address });
  const fixed: number[] = [];
  (topics as any[]).forEach((t, i) => { if (t != null) { q.set(`topic${i}`, String(t).toLowerCase()); fixed.push(i); } });
  for (let i = 0; i < fixed.length; i++) for (let j = i + 1; j < fixed.length; j++) q.set(`topic${fixed[i]}_${fixed[j]}_opr`, "and");
  const t0 = Date.now(), tag = `${address.slice(0, 10)} ${String((topics as any[])[0] ?? "").slice(0, 10)}`;
  try {
    let list: any[] = [];
    // The API caps a response at 1000 logs (oldest first): continue from the last block seen, a few pages at most,
    // then fall back to the RPC windows for anything bigger.
    for (let pageN = 0; ; pageN++) {
      const body: any = await blockscoutRaw(q);
      const got = Array.isArray(body?.result) ? body.result : null;
      if (!got) { if (/no (logs|records) found/i.test(String(body?.message))) break; throw new Error(String(body?.message || "bad response")); }
      list.push(...got);
      if (got.length < 1000) break;
      if (pageN >= 7) return null;
      q.set("fromBlock", String(BigInt(got[got.length - 1].blockNumber)));
    }
    const seen = new Set<string>();
    list = list.filter((l) => { const k = `${l.transactionHash}:${l.logIndex}`; if (seen.has(k)) return false; seen.add(k); return true; });
    indexFails = 0; logStats.index++;
    if (Date.now() - t0 > 3000) console.log(`blockscout slow ${Date.now() - t0}ms ${tag} n=${list.length}`);
    return list.map((l: any) => ({
      address: String(l.address).toLowerCase(), topics: (l.topics ?? []).filter((t: any) => t), data: l.data ?? "0x",
      blockNumber: BigInt(l.blockNumber), transactionHash: l.transactionHash, logIndex: l.logIndex != null ? Number(BigInt(l.logIndex)) : null,
    })) as any;
  } catch (e: any) {
    if (/allowance used up/.test(String(e?.message))) return null; // background only: the RPC takes over, scans are not affected
    logStats.indexErrors++;
    console.error(`blockscout log search failed after ${Date.now() - t0}ms ${tag}: ${String(e?.message || e).slice(0, 160)}`);
    if (/ 402:/.test(String(e?.message))) indexOffUntil = Math.min(nextUtcMidnight(), Date.now() + 30 * 60_000);
    else if (/ 40[13]:/.test(String(e?.message))) indexOffUntil = Date.now() + 30 * 60_000; // blocked: retrying will not help
    else if (++indexFails >= 3) { indexOffUntil = Date.now() + 5 * 60_000; indexFails = 0; } // stop asking for a while
    return null;
  }
}

const firstLog = new Map<string, Promise<bigint>>();
/** Block of the contract's first log (rounded down to its 10M window), or head+1 if it never logged. */
// measured Dec 2026 (10M-block windows): skips the probe calls for contracts the scanner always searches
const KNOWN_FIRST: Record<string, bigint> = {
  "0x65d667870e7b5b4b7113e5bab255efe052cf3b36": 10_000_000n, "0xd3c2280f23d813be8f9a6b5452753efff7799fd7": 20_000_000n,
  "0x7ed598bcef8bd9edd8c97a195c6d13f40801ec7e": 20_000_000n, "0x050e5c224466e2d377a7e555e139d51268239b39": 20_000_000n,
  "0x7e1eabd52ae29598e6483f72dcf1a70b14284db8": 20_000_000n, "0x22e9504714c7cdfb464863d3c7df61b27b05ef79": 40_000_000n,
  "0x26d2f7acb07707034406a0dc458351bb63c02553": 60_000_000n, "0x134216de473810945cd63d6c874e7a5c42e64ced": 120_000_000n,
  "0xd35e9ca72f64c7f93be30fad67524323396b36d7": 20_000_000n,
};
function firstLogBlock(address: Address): Promise<bigint> {
  const k = address.toLowerCase();
  if (KNOWN_FIRST[k] != null) return Promise.resolve(KNOWN_FIRST[k]);
  if (!firstLog.has(k)) firstLog.set(k, (async () => {
    const to = await head();
    for (let s = 0n; s <= to; s += LOG_WINDOW) {
      const e = s + LOG_WINDOW - 1n > to ? to : s + LOG_WINDOW - 1n;
      try {
        // one cheap probe per window: any log from this address in the window?
        const r = await withLogRetry(() => logClient.request({ method: "eth_getLogs", params: [{ fromBlock: toHex(s), toBlock: toHex(e), address }] as any }) as Promise<any[]>);
        if (r.length) return s;
      } catch { return s; } // too many results: it is active here
    }
    return to + 1n;
  })().catch(() => 0n));
  return firstLog.get(k)!;
}

async function logsRange(topics: Topics, address: Address | Address[] | undefined, a: bigint, b: bigint, depth = 0): Promise<Log[]> {
  try {
    const logs = await withLogRetry(() => logClient.request({
      method: "eth_getLogs",
      params: [{ fromBlock: toHex(a), toBlock: toHex(b), topics, ...(address ? { address } : {}) }] as any,
    }) as Promise<any[]>);
    return logs.map((l) => ({ ...l, blockNumber: BigInt(l.blockNumber) }));
  } catch (e: any) {
    const allowed = /only (\d+) are allowed/.exec(String(e?.details || e?.message));
    if (allowed && depth === 0) {
      const n = BigInt(allowed[1]);
      const out: Log[] = [];
      for (let s = a; s <= b; s += n) out.push(...await logsRange(topics, address, s, s + n - 1n > b ? b : s + n - 1n, 1));
      return out;
    }
    if (b <= a || depth > 16) throw e;
    const mid = a + (b - a) / 2n; // most likely over the 10k-result cap: split
    const x = await logsRange(topics, address, a, mid, depth + 1);
    const y = await logsRange(topics, address, mid + 1n, b, depth + 1);
    return [...x, ...y];
  }
}

const toHex = (n: bigint) => `0x${n.toString(16)}` as Hex;
export const topicAddr = (a: Address) => `0x${a.slice(2).toLowerCase().padStart(64, "0")}` as Hex;
export const addrFromTopic = (t?: Hex | null) => (t ? (`0x${t.slice(26)}`.toLowerCase() as Address) : null);

export async function pool<I, O>(items: I[], n: number, fn: (x: I) => Promise<O>): Promise<O[]> {
  const out = new Array<O>(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.max(1, Math.min(n, items.length)) }, async () => {
    while (next < items.length) { const i = next++; out[i] = await fn(items[i]); }
  }));
  return out;
}

/** Alchemy enhanced API call (Token / NFT APIs). Only when ALCHEMY_KEY is set. */
export async function alchemy<T = any>(method: string, params: unknown[]): Promise<T> {
  return withRetry(() => client.request({ method: method as any, params: params as any }) as Promise<T>);
}
export async function alchemyNft<T = any>(path: string): Promise<T> {
  return withRetry(async () => {
    const r = await fetch(`https://robinhood-mainnet.g.alchemy.com/nft/v3/${ALCHEMY_KEY}/${path}`, { signal: AbortSignal.timeout(20_000) });
    if (r.status === 429) throw Object.assign(new Error("429"), { status: 429 });
    if (!r.ok) throw new Error(`alchemy nft ${r.status}`);
    return r.json() as Promise<T>;
  });
}

// Tiny helper run only inside eth_call (never deployed): returns EXTCODESIZE for each 32-byte word of calldata.
const CODE_SIZE_HELPER = "0x60005b8036111560155780353b81526020016002565b6000f3" as Hex;
const HELPER_AT = "0x00000000000000000000000000000000c0de5100" as Address;
/** Which addresses are contracts, in one eth_call per 500 addresses instead of one eth_getCode each. */
export async function hasCode(addrs: Address[]): Promise<boolean[]> {
  const out: boolean[] = [];
  for (let i = 0; i < addrs.length; i += 500) {
    const part = addrs.slice(i, i + 500);
    const data = (`0x${part.map((a) => a.slice(2).toLowerCase().padStart(64, "0")).join("")}`) as Hex;
    const r = await withRetry(() => client.call({ to: HELPER_AT, data, stateOverride: [{ address: HELPER_AT, code: CODE_SIZE_HELPER }] })).catch(() => null);
    const hex = r?.data?.slice(2) ?? "";
    if (hex.length !== part.length * 64) {
      // fallback: one by one
      const codes = await pool(part, 6, (s) => client.getCode({ address: s }).catch(() => undefined));
      out.push(...codes.map((c) => !!c && c !== "0x"));
    } else for (let j = 0; j < part.length; j++) out.push(BigInt(`0x${hex.slice(j * 64, j * 64 + 64)}`) > 0n);
  }
  return out;
}

// Verified contract names from the explorer; they practically never change, so they are kept for 30 days.
const nameMemo = new Map<string, string | null>();
export async function contractNames(addrs: Address[]): Promise<Map<string, string | null>> {
  const out = new Map<string, string | null>();
  const rc = await sharedCache();
  await pool(addrs.map((a) => a.toLowerCase()), 4, async (a) => {
    if (nameMemo.has(a)) { out.set(a, nameMemo.get(a)!); return; }
    const k = `cname:${a}`;
    const hit = rc ? await rc.get(k).catch(() => undefined) : undefined;
    if (hit !== undefined && hit !== null) { const v = (hit as any).n ?? null; nameMemo.set(a, v); out.set(a, v); return; }
    if (!indexReady()) return;
    try {
      const body: any = await blockscoutFetch(new URLSearchParams({ module: "contract", action: "getsourcecode", address: a }));
      const r = Array.isArray(body?.result) ? body.result[0] : null;
      let name: string | null = r?.ContractName || null;
      const impl = r?.ImplementationAddress || r?.Implementation;
      if (name && /proxy/i.test(name) && impl && /^0x[0-9a-f]{40}$/i.test(impl)) {
        const b2: any = await blockscoutFetch(new URLSearchParams({ module: "contract", action: "getsourcecode", address: impl })).catch(() => null);
        const n2 = Array.isArray(b2?.result) ? b2.result[0]?.ContractName : null;
        name = n2 || null; // a verified proxy in front of unverified code says nothing about what it does
      }
      nameMemo.set(a, name); out.set(a, name);
      if (rc) void rc.set(k, { n: name }, { ttl: 30 * 86400, name: "" }).catch(() => {});
    } catch { /* unknown for now */ }
  });
  if (nameMemo.size > 50_000) nameMemo.clear();
  return out;
}
