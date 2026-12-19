// Fees still inside launchpad LP positions, for launchpads small enough to check live: every launch's collect call
// is simulated (eth_simulateV1 with transfer tracing) and what leaves the pool is counted. That is the whole fee
// (creator and platform shares together), the same way the locker snapshots count it.
import { decodeEventLog, encodeFunctionData, erc20Abi, formatUnits, parseAbi, parseAbiItem, toEventSelector, type Address, type Hex } from "viem";
import { client, logsAll, pool, reads, withRetry } from "./scanner/chain";
import { USDG, WETH } from "./scanner/config";
import { prices } from "./scanner/prices";
import quoteTokens from "./scanner/data/pons-quote-tokens.json";

const TRANSFER = toEventSelector(parseAbiItem("event Transfer(address indexed from, address indexed to, uint256 value)"));
const ETH_PSEUDO = "0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee";
const QUOTE = new Map<string, number>([[WETH.toLowerCase(), 18], [ETH_PSEUDO, 18], [USDG.toLowerCase(), 6], ...quoteTokens.map((q) => [q.address.toLowerCase(), q.decimals] as [string, number])]);
const lc = (a: string) => a.toLowerCase();
// money arriving here is not a payout: the v4 PoolManager (a swap leg) and the zero address (WETH unwrapped to ETH)
const NOT_PAYEES = new Set(["0x8366a39cc670b4001a1121b8f6a443a643e40951", "0x0000000000000000000000000000000000000000"]);
const word = (data: Hex, i: number) => `0x${data.slice(2 + 64 * i + 24, 2 + 64 * (i + 1))}`.toLowerCase() as Address;

type Item = { launch: string; from: Address; to: Address; data: Hex };
export type PositionResult = { usd: number; eth: number; top: { token: string; symbol?: string; usd: number }[]; launches: number };

/** Quote-token amount each call moves out (sum of positive net changes, so hops through lockers are not counted twice). */
export async function simulate(items: Item[]): Promise<Map<string, Map<string, bigint>>> {
  const per = new Map<string, Map<string, bigint>>();
  const chunks: Item[][] = [];
  for (let i = 0; i < items.length; i += 25) chunks.push(items.slice(i, i + 25));
  await pool(chunks, 3, async (chunk) => {
    // one block state per call: each launch is checked on its own against the current chain
    const res: any = await withRetry(() => client.request({
      method: "eth_simulateV1" as any,
      params: [{ blockStateCalls: chunk.map((c) => ({ calls: [{ from: c.from, to: c.to, data: c.data }] })), traceTransfers: true }, "latest"] as any,
    })).catch(() => null);
    (res ?? []).forEach((block: any, i: number) => {
      const call = block?.calls?.[0];
      if (!call || call.status !== "0x1") return;
      const net = new Map<string, bigint>(); // token:address -> change
      for (const l of call.logs ?? []) {
        if (l.topics?.[0] !== TRANSFER || l.topics.length !== 3) continue;
        const t = lc(l.address); if (!QUOTE.has(t)) continue;
        const v = BigInt(l.data), a = `0x${l.topics[1].slice(26)}`, b = `0x${l.topics[2].slice(26)}`;
        net.set(`${t}:${a}`, (net.get(`${t}:${a}`) ?? 0n) - v);
        net.set(`${t}:${b}`, (net.get(`${t}:${b}`) ?? 0n) + v);
      }
      const out = per.get(chunk[i].launch) ?? new Map<string, bigint>();
      for (const [k, v] of net) if (v > 0n && !NOT_PAYEES.has(k.split(":")[1])) { const t = k.split(":")[0] === ETH_PSEUDO ? WETH.toLowerCase() : k.split(":")[0]; out.set(t, (out.get(t) ?? 0n) + v); }
      if (out.size) per.set(chunk[i].launch, out);
    });
  });
  return per;
}

export async function value(per: Map<string, Map<string, bigint>>, launches: number): Promise<PositionResult> {
  const toks = [...new Set([...per.values()].flatMap((m) => [...m.keys()]))];
  const px = await prices([WETH, ...toks] as Address[]);
  const ethUsd = px.get(lc(WETH))?.usd ?? 0;
  let usd = 0, eth = 0;
  const rows: [string, number][] = [];
  for (const [launch, m] of per) {
    let u = 0;
    for (const [t, v] of m) {
      const n = Number(formatUnits(v, QUOTE.get(t) ?? 18));
      if (t === lc(WETH)) eth += n;
      u += n * (t === lc(WETH) ? ethUsd : px.get(t)?.usd ?? 0);
    }
    usd += u; rows.push([launch, u]);
  }
  const best = rows.sort((a, b) => b[1] - a[1]).filter(([, u]) => u >= 1).slice(0, 8);
  const syms = await reads<string>(best.map(([t]) => ({ address: t as Address, abi: erc20Abi, functionName: "symbol" })));
  return { usd, eth, launches, top: best.map(([token, u], i) => ({ token, symbol: syms[i] ? String(syms[i]).slice(0, 24) : undefined, usd: Math.round(u) })) };
}

// ---- Clanker: the LP locker's collectRewards(token) is open to anyone
const CLANKER = "0xd3f2cc1731b7fd17f28798835c2e02f0a1839a94" as Address;
const clankerCreated = parseAbiItem("event TokenCreated(address msgSender, address indexed tokenAddress, address indexed tokenAdmin, string tokenImage, string tokenName, string tokenSymbol, string tokenMetadata, string tokenContext, int24 startingTick, address poolHook, bytes32 poolId, address pairedToken, address locker, address mevModule, uint256 extensionsSupply, address[] extensions)");
export async function clankerPositions(): Promise<PositionResult> {
  const logs = await logsAll([toEventSelector(clankerCreated)], CLANKER);
  const items: Item[] = [];
  for (const l of logs) {
    try {
      const e: any = decodeEventLog({ abi: [clankerCreated], data: l.data, topics: l.topics as any });
      items.push({ launch: lc(e.args.tokenAddress), from: e.args.tokenAdmin, to: e.args.locker, data: encodeFunctionData({ abi: parseAbi(["function collectRewards(address token)"]), functionName: "collectRewards", args: [e.args.tokenAddress] }) });
    } catch { /* other event shape */ }
  }
  return value(await simulate(items), items.length);
}

// ---- DYOR.fun: claim(positionId) on the locker, from the launch's fee recipient
const DYOR = "0x80b42aed46d73f47119dc444bea28a9e68f32bf4" as Address;
const DYOR_LOCKER = "0xa8fb5ffb66e8a3a91ef1e18de91432d46aab5871" as Address;
const dyorLaunched = parseAbiItem("event TokenLaunched(address indexed token, address indexed deployer, address indexed dexFactory, address pairToken, address pool, uint256 positionId, uint256 restrictionsEndBlock, uint256 initialBuyAmount, string metadataURI, address feeRecipient)");
export async function dyorPositions(): Promise<PositionResult> {
  const logs = await logsAll([toEventSelector(dyorLaunched)], DYOR);
  const items: Item[] = [];
  for (const l of logs) {
    try {
      const e: any = decodeEventLog({ abi: [dyorLaunched], data: l.data, topics: l.topics as any });
      items.push({ launch: lc(e.args.token), from: e.args.feeRecipient, to: DYOR_LOCKER, data: encodeFunctionData({ abi: parseAbi(["function claim(uint256 positionId)"]), functionName: "claim", args: [e.args.positionId] }) });
    } catch { /* skip */ }
  }
  return value(await simulate(items), items.length);
}

// ---- RealFun and Flap: same launch event; RealFun harvestFees(token), Flap collectV4Fees(token)
const LAUNCH_EVT = toEventSelector(parseAbiItem("event TokenCreated(uint256 ts, address creator, uint256 nonce, address token, string name, string symbol, string meta)"));
async function byCreatedToken(launcher: Address, fn: string): Promise<PositionResult> {
  const logs = await logsAll([LAUNCH_EVT], launcher);
  const abi = parseAbi([`function ${fn}(address token)`]);
  const items: Item[] = logs.map((l) => ({ launch: word(l.data as Hex, 3), from: word(l.data as Hex, 1), to: launcher, data: encodeFunctionData({ abi, functionName: fn, args: [word(l.data as Hex, 3)] } as any) }));
  return value(await simulate(items), items.length);
}
export const realfunPositions = () => byCreatedToken("0xa3a71925be892c609ac4be4efe918dc9c35fc5e8", "harvestFees");
export const flapPositions = () => byCreatedToken("0x26605f322f7ff986f381bb9a6e3f5dab0beaeb09", "collectV4Fees");

// ---- Klik: collectFees(token) only from the token's creator (tokenInfoByAddress word 3)
const KLIK = "0x16cf6788b762ee8969744586ed16fc5705140dd7" as Address;
const KLIK_CREATED = "0x60122e78030aba0a2e4a67adb3e52b411343cc51778f919095d3fe394090c1b2" as Hex; // (address token)
export async function klikPositions(): Promise<PositionResult> {
  const tokens = [...new Set((await logsAll([KLIK_CREATED], KLIK)).map((l) => word(l.data as Hex, 0)))];
  const info = await reads<any>(tokens.map((t) => ({ address: KLIK, abi: parseAbi(["function tokenInfoByAddress(address) view returns (address, string, string, address)"]), functionName: "tokenInfoByAddress", args: [t] })));
  const abi = parseAbi(["function collectFees(address token) returns (uint256)"]);
  const items: Item[] = tokens.flatMap((t, i) => (info[i]?.[3] ? [{ launch: t, from: info[i][3] as Address, to: KLIK, data: encodeFunctionData({ abi, functionName: "collectFees", args: [t] }) }] : []));
  return value(await simulate(items), items.length);
}

// ---- ApeStore: collectFees(token) on the launcher, open to anyone (launch event: token in topic 1)
const APESTORE = "0x6e4910ea5a04376032f6564da9a9e4e88b7a87c1" as Address;
const APE_CREATED = "0xb378e89b40ac5bbe0e2241b596fbe1adc3cf1fb7c982aa1b4560165cf264ee93" as Hex;
export async function apestorePositions(): Promise<PositionResult> {
  const tokens = [...new Set((await logsAll([APE_CREATED], APESTORE)).map((l) => `0x${String(l.topics[1]).slice(26)}`.toLowerCase() as Address))];
  const abi = parseAbi(["function collectFees(address token)"]);
  const items: Item[] = tokens.map((t) => ({ launch: t, from: "0x000000000000000000000000000000000000dEaD" as Address, to: APESTORE, data: encodeFunctionData({ abi, functionName: "collectFees", args: [t] }) }));
  return value(await simulate(items), items.length);
}
