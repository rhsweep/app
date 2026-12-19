// Creator fees on other Robinhood Chain launchpads: hood.fun, Klik, Bankr (Doppler), Trench.
// Every amount is exact: the claim is simulated from the wallet with eth_simulateV1 (traceTransfers) and we
// add up what would land in the wallet, in ETH and tokens. Nothing is sent.
import { encodeFunctionData, parseAbi, parseAbiItem, toEventSelector, type Address, type Hex } from "viem";
import { client, logsAll, nftIdsReceived, pool, reads, topicAddr, withRetry } from "../chain";
import { USDG, WETH, ZERO } from "../config";
import quoteTokens from "../data/pons-quote-tokens.json";
import { amounts, sumUsd } from "../tokens";
import type { Ctx, Finding, ModuleResult } from "../types";
import { apestore, bottomfun, clanker, dyorfun, flap, longxyz, realfun } from "./morepads";

const HOODFUN = ["0x5fcc1df0dc020cf454e742e9a8ae2554c37a452c", "0x6a63d96ef77ae569fcb85934cf1bd1ec7fe9b33d"] as Address[];
const KLIK = "0x16cF6788B762EE8969744586eD16fc5705140dd7" as Address;
const TRENCH_SPLITTER = "0x74a40b65320c717F0ECF74f68CcB910edCd08e22" as Address;
const BANKR_API = "https://api.bankr.bot/public/doppler/creator-fees/";

const hoodAbi = parseAbi(["function creatorFees(address token) view returns (uint256)", "function claimCreatorFees(address token)"]);
const HOOD_CREATED = toEventSelector(parseAbiItem("event TokenCreated(address indexed token, address indexed creator, string name, string symbol, string metadataURI, uint256 virtualEth, uint256 virtualTokens, uint256 curveSupply)"));
const klikAbi = parseAbi(["function getAllTokensByCreator(address creator) view returns (address[])", "function collectFees(address token) returns (uint256)"]);
const dopplerAbi = parseAbi(["function collectFees(bytes32 poolId) returns (uint128 fees0, uint128 fees1)"]);
const trenchAbi = parseAbi(["function claim(address creator)"]);

const TRANSFER = toEventSelector(parseAbiItem("event Transfer(address indexed from, address indexed to, uint256 value)"));
const ETH_PSEUDO = "0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee"; // eth_simulateV1 traceTransfers emits native moves from here

type Call = { to: Address; data: Hex };

/** What `calls`, sent in order from `wallet`, would pay into the wallet (token → raw). Null if any call reverts. */
export async function simulateGains(wallet: Address, calls: Call[]): Promise<Map<string, bigint> | null> {
  if (!calls.length) return new Map();
  const res: any = await withRetry(() => client.request({
    method: "eth_simulateV1" as any,
    params: [{ blockStateCalls: [{ calls: calls.map((c) => ({ from: wallet, to: c.to, data: c.data })) }], traceTransfers: true }, "latest"] as any,
  }));
  const out = new Map<string, bigint>();
  const me = topicAddr(wallet).toLowerCase();
  for (const c of res?.[0]?.calls ?? []) {
    if (c.status !== "0x1") return null;
    for (const l of c.logs ?? []) {
      if (l.topics?.[0] !== TRANSFER || l.topics.length !== 3 || l.topics[2].toLowerCase() !== me) continue;
      const token = l.address.toLowerCase() === ETH_PSEUDO ? ZERO : l.address.toLowerCase();
      out.set(token, (out.get(token) ?? 0n) + BigInt(l.data));
    }
  }
  return out;
}

/** Gains of each call on its own terms, in one simulation: calls run in order from `wallet`; a call that reverts
 *  gets null and the rest carry on. Much cheaper than one simulation per call for wallets with many launches. */
export async function simulateEach(wallet: Address, calls: Call[]): Promise<(Map<string, bigint> | null)[]> {
  if (!calls.length) return [];
  const res: any = await withRetry(() => client.request({
    method: "eth_simulateV1" as any,
    params: [{ blockStateCalls: [{ calls: calls.map((c) => ({ from: wallet, to: c.to, data: c.data })) }], traceTransfers: true }, "latest"] as any,
  }));
  const me = topicAddr(wallet).toLowerCase();
  return (res?.[0]?.calls ?? []).map((c: any) => {
    if (c.status !== "0x1") return null;
    const out = new Map<string, bigint>();
    for (const l of c.logs ?? []) {
      if (l.topics?.[0] !== TRANSFER || l.topics.length !== 3 || l.topics[2].toLowerCase() !== me) continue;
      const token = l.address.toLowerCase() === ETH_PSEUDO ? ZERO : l.address.toLowerCase();
      out.set(token, (out.get(token) ?? 0n) + BigInt(l.data));
    }
    return out;
  });
}

export async function finding(platform: string, wallet: Address, calls: Call[], note: string, url: string): Promise<Finding | null> {
  const gains = await simulateGains(wallet, calls).catch(() => null);
  if (!gains || !gains.size) return null;
  const a = await amounts([...gains].filter(([, v]) => v > 0n).map(([token, raw]) => ({ token: token as Address, raw })));
  if (!a.length) return null;
  const usd = sumUsd(a);
  if (usd != null && usd < 0.01) return null; // worth less than a cent: not worth a transaction
  return {
    kind: "launchpad_fees", title: `${platform} creator fees`, amounts: a, usd: sumUsd(a), status: "ready",
    action: `Claim from ${platform} (${note})`, ref: { platform, url }, data: { calls },
  };
}

async function hoodfun(w: Address): Promise<Finding | null> {
  const tokens = new Map<string, Address>();
  for (const lp of HOODFUN) for (const l of await logsAll([HOOD_CREATED, null, topicAddr(w)], lp)) tokens.set(`0x${l.topics[1]!.slice(26)}`, lp);
  if (!tokens.size) return null;
  const list = [...tokens];
  const fees = await reads<bigint>(list.map(([t, lp]) => ({ address: lp, abi: hoodAbi, functionName: "creatorFees", args: [t as Address] })));
  const calls = list.filter((_, i) => (fees[i] ?? 0n) > 0n).map(([t, lp]) => ({ to: lp, data: encodeFunctionData({ abi: hoodAbi, functionName: "claimCreatorFees", args: [t as Address] }) }));
  return finding("hood.fun", w, calls, `${calls.length} token${calls.length === 1 ? "" : "s"}`, "https://hood.fun");
}

async function klik(w: Address): Promise<Finding | null> {
  const [tokens] = await reads<Address[]>([{ address: KLIK, abi: klikAbi, functionName: "getAllTokensByCreator", args: [w] }]);
  if (!tokens?.length) return null;
  // collectFees reverts for anyone but the current fee receiver and when there is nothing: try each alone
  const cand = tokens.slice(-50).map((t) => ({ to: KLIK, data: encodeFunctionData({ abi: klikAbi, functionName: "collectFees", args: [t] }) }));
  const ok = await pool(cand, 6, (c) => simulateGains(w, [c]).then((g) => !!g && [...g.values()].some((v) => v > 0n)).catch(() => false));
  const calls = cand.filter((_, i) => ok[i]);
  return finding("Klik", w, calls, `${calls.length} token${calls.length === 1 ? "" : "s"}`, "https://klik.finance");
}

async function bankr(w: Address): Promise<Finding | null> {
  let rows: any[] = [];
  try {
    const r = await fetch(BANKR_API + w.toLowerCase(), { signal: AbortSignal.timeout(15_000) });
    if (!r.ok) return null;
    rows = ((await r.json()).tokens || []).filter((t: any) => t.chain === "robinhood" && t.source === "doppler" && /^0x[0-9a-fA-F]{64}$/.test(t.poolId) && /^0x[0-9a-fA-F]{40}$/.test(t.initializer));
  } catch { return null; }
  const cand = rows.slice(0, 50).map((t) => ({ to: t.initializer as Address, data: encodeFunctionData({ abi: dopplerAbi, functionName: "collectFees", args: [t.poolId as Hex] }) }));
  const ok = await pool(cand, 6, (c) => simulateGains(w, [c]).then((g) => !!g && [...g.values()].some((v) => v > 0n)).catch(() => false));
  const calls = cand.filter((_, i) => ok[i]);
  return finding("Bankr", w, calls, `${calls.length} launch${calls.length === 1 ? "" : "es"}`, "https://bankr.bot");
}

async function trench(w: Address): Promise<Finding | null> {
  const calls = [{ to: TRENCH_SPLITTER, data: encodeFunctionData({ abi: trenchAbi, functionName: "claim", args: [w] }) }];
  return finding("Trench", w, calls, "graduated positions", "https://trench.fun");
}


// ------------------------------------------------------------------ more launchpads

const O1_ESCROWS = [
  "0xc5444b417a04a7E1b9C1E327c7D499803c14E5EF", // o1 Standard
  "0x1Dede99A17e1C7775541d73B675470Ba4BeE0318", // o1 Tax
  "0x4Bf2F5636778ce67C545fD26de46CFe5402d0152", // o1 Launchpad-of-Launchpads child
] as Address[];
const o1Abi = parseAbi(["function owed(address recipient, address currency) view returns (uint256)", "function claimTo(address currency, address destination)"]);
const FEE_HOOK = "0xd4ecfa747b1fb2c9195dba71a3f8033cf70e6088" as Address;
const feeHookAbi = parseAbi(["function claimableFees(address, address) view returns (uint256)", "function claimFees(address currency)"]);
const NOXA_LOCKERS = ["0x173d8370B4F67535D406F2F46168ec48aa03d26E", "0x7F03effbd7ceB22A3f80Dd468f67eF27826acD85"] as Address[]; // RobinFun, Noxa
const POSITION_REGISTERED = toEventSelector(parseAbiItem("event PositionRegistered(address indexed token, uint256 indexed positionId, address indexed feeWallet, address positionManager)"));
const noxaAbi = parseAbi(["function claimFees(address token) returns (uint256, uint256)"]);
const LAUNCHHOOD_LOCKER = "0x99B79154Ff4Fc0e313549B809254B02722631ee0" as Address;
const LH_REGISTERED = toEventSelector(parseAbiItem("event Registered(uint256 indexed tokenId, address indexed creator, address indexed meme, uint16 creatorShareBps)"));
const lhAbi = parseAbi(["function collectMany(uint256[] tokenIds)"]);
const CC0_FEE_LOCKERS = ["0x343d77D94A119D5cEA495aeE8336A3a7Aa5CD385"] as Address[];
const CC0_PAIRED_FACTORY = "0x65D667870E7B5b4b7113e5BaB255efE052cf3B36" as Address;
const CC0_PAIRED_LOCKER = "0x4FbAccF2CC6aA1F93a99eA087003Ad61af6608CA" as Address;
const CC0_CREATED = toEventSelector(parseAbiItem("event TokenCreated(address msgSender, address indexed tokenAddress, address indexed tokenAdmin, string tokenImage, string tokenName, string tokenSymbol, string tokenMetadata, string tokenContext, int24 startingTick, address poolHook, bytes32 poolId, address pairedToken, address locker, address mevModule, uint256 extensionsSupply, address[] extensions)"));
const cc0Abi = parseAbi(["function availableFees(address feeOwner, address token) view returns (uint256)", "function claim(address feeOwner, address token)", "function feeLocker() view returns (address)", "function collectRewards(address token)"]);
const WINR_LOCKER = "0xfDf0Be1BAaD1ea8Ad003e1f488e77544Eb4a6Ce8" as Address;
const winrAbi = parseAbi(["function getLpTokenIdsForCreator(address creator) view returns (uint256[])", "function collectRewards(uint256 tokenId)"]);
const BAGS_FACTORY = "0xe8Cc4431adF8b5A847C113EF0c6af9043219Cb37" as Address;
const BAGS_CREATED = toEventSelector(parseAbiItem("event TokenCreated(address indexed token, address indexed curve, address indexed creator, address feeShare, address partner, bytes32 poolId, string name, string symbol, string metadataURI)"));
const bagsAbi = parseAbi(["function claim(bool unwrap)"]);
const UNI_VAULTS = ["0x26d2F7AcB07707034406a0dC458351Bb63C02553", "0xd35E9CA72F64C7F93BE30fad67524323396B36D7"] as Address[];
const NFT_TRANSFER = toEventSelector(parseAbiItem("event Transfer(address indexed from, address indexed to, uint256 indexed tokenId)"));
const uniVaultAbi = parseAbi(["function ownerOf(uint256) view returns (address)", "function claim(uint256 tokenId, uint256 minCurrency0Amount, uint256 minCurrency1Amount)"]);
const SAFEHOOD = "0x8E0b175a36ee0854Cc2dC7AeC4B3f90857A059ca" as Address;
const safehoodAbi = parseAbi(["function creatorPending(address) view returns (uint256)", "function withdraw()"]);

const CURRENCIES = [...new Set([ZERO, WETH, USDG, ...quoteTokens.map((q) => q.address)].map((a) => a.toLowerCase()))] as Address[];

async function o1(w: Address): Promise<Finding | null> {
  const owed = await reads<bigint>(O1_ESCROWS.flatMap((e) => CURRENCIES.map((c) => ({ address: e, abi: o1Abi, functionName: "owed", args: [w, c] }))));
  const calls: Call[] = [];
  O1_ESCROWS.forEach((e, ei) => CURRENCIES.forEach((c, ci) => {
    if ((owed[ei * CURRENCIES.length + ci] ?? 0n) > 0n) calls.push({ to: e, data: encodeFunctionData({ abi: o1Abi, functionName: "claimTo", args: [c, w] }) });
  }));
  return finding("o1 Exchange", w, calls, `${calls.length} balance${calls.length === 1 ? "" : "s"}`, "https://o1.exchange");
}

async function feeHook(w: Address): Promise<Finding | null> {
  const cur = [ZERO, WETH, USDG] as Address[];
  const a = await reads<bigint>(cur.flatMap((c) => [
    { address: FEE_HOOK, abi: feeHookAbi, functionName: "claimableFees", args: [w, c] },
    { address: FEE_HOOK, abi: feeHookAbi, functionName: "claimableFees", args: [c, w] },
  ]));
  const calls = cur.filter((_, i) => (a[i * 2] ?? 0n) > 0n || (a[i * 2 + 1] ?? 0n) > 0n).map((c) => ({ to: FEE_HOOK, data: encodeFunctionData({ abi: feeHookAbi, functionName: "claimFees", args: [c] }) }));
  return finding("Launchpad fee hook", w, calls, "pool fees", "https://robinhoodchain.blockscout.com/address/" + FEE_HOOK);
}

async function noxa(w: Address): Promise<Finding | null> {
  const calls: Call[] = [];
  for (const locker of NOXA_LOCKERS) {
    const logs = await logsAll([POSITION_REGISTERED, null, null, topicAddr(w)], locker);
    for (const t of new Set(logs.map((l) => `0x${l.topics[1]!.slice(26)}` as Address)))
      calls.push({ to: locker, data: encodeFunctionData({ abi: noxaAbi, functionName: "claimFees", args: [t] }) });
  }
  return keepPaying("RobinFun / Noxa", w, calls, "https://fun.noxa.fi");
}

async function launchHood(w: Address): Promise<Finding | null> {
  const logs = await logsAll([LH_REGISTERED, null, topicAddr(w)], LAUNCHHOOD_LOCKER);
  const ids = [...new Set(logs.map((l) => BigInt(l.topics[1]!)))];
  if (!ids.length) return null;
  const calls = [{ to: LAUNCHHOOD_LOCKER, data: encodeFunctionData({ abi: lhAbi, functionName: "collectMany", args: [ids] }) }];
  return finding("LaunchHood", w, calls, `${ids.length} coin${ids.length === 1 ? "" : "s"}`, "https://launchhood.com/claim");
}

async function cc0(w: Address): Promise<Finding | null> {
  const [pairedFeeLocker] = await reads<Address>([{ address: CC0_PAIRED_LOCKER, abi: cc0Abi, functionName: "feeLocker" }]);
  const lockers = [...new Set([...CC0_FEE_LOCKERS, ...(pairedFeeLocker ? [pairedFeeLocker] : [])].map((x) => x.toLowerCase()))] as Address[];
  const created = await logsAll([CC0_CREATED, null, topicAddr(w)], CC0_PAIRED_FACTORY);
  const mine = [...new Set(created.map((l) => `0x${l.topics[1]!.slice(26)}` as Address))];
  const tokens = [...new Set([WETH.toLowerCase(), USDG.toLowerCase(), ...mine.map((t) => t.toLowerCase())])] as Address[];
  // pull the latest LP fees of the wallet's own launches into the fee locker first (permissionless),
  // then keep each claim that pays the wallet when run after those collects
  const pre: Call[] = mine.slice(0, 30).map((t) => ({ to: CC0_PAIRED_LOCKER, data: encodeFunctionData({ abi: cc0Abi, functionName: "collectRewards", args: [t] }) }));
  const preOk = pre.length ? (await simulateGains(w, pre).catch(() => null)) != null : true;
  const before = preOk ? pre : [];
  const cand = lockers.flatMap((l) => tokens.map((t) => ({ to: l, data: encodeFunctionData({ abi: cc0Abi, functionName: "claim", args: [w, t] }) })));
  const ok = await pool(cand, 6, (c) => simulateGains(w, [...before, c]).then((g) => !!g && [...g.values()].some((v) => v > 0n)).catch(() => false));
  const claims = cand.filter((_, i) => ok[i]);
  return claims.length ? finding("cc0.company", w, [...before, ...claims], `${claims.length} balance${claims.length === 1 ? "" : "s"}`, "https://cc0.company") : null;
}

async function winr(w: Address): Promise<Finding | null> {
  const [ids] = await reads<bigint[]>([{ address: WINR_LOCKER, abi: winrAbi, functionName: "getLpTokenIdsForCreator", args: [w] }]);
  const calls = (ids ?? []).slice(0, 50).map((id) => ({ to: WINR_LOCKER, data: encodeFunctionData({ abi: winrAbi, functionName: "collectRewards", args: [id] }) }));
  return keepPaying("WINR", w, calls, "https://www.winr.games/claim");
}

async function bags(w: Address): Promise<Finding | null> {
  const logs = await logsAll([BAGS_CREATED, null, null, topicAddr(w)], BAGS_FACTORY);
  const shares = [...new Set(logs.map((l) => `0x${l.data.slice(26, 66)}` as Address))];
  const calls = shares.map((fs) => ({ to: fs, data: encodeFunctionData({ abi: bagsAbi, functionName: "claim", args: [true] }) }));
  return keepPaying("Bags", w, calls, "https://bags.fm");
}

async function uniLaunchpad(w: Address): Promise<Finding | null> {
  const calls: Call[] = [];
  for (const v of UNI_VAULTS) {
    const fromIndex = await nftIdsReceived(w, v);
    const ids = fromIndex ?? [...new Set((await logsAll([NFT_TRANSFER, null, topicAddr(w)], v)).filter((l) => l.topics.length === 4).map((l) => BigInt(l.topics[3]!)))];
    const owners = await reads<Address>(ids.map((id) => ({ address: v, abi: uniVaultAbi, functionName: "ownerOf", args: [id] })));
    ids.forEach((id, i) => { if (owners[i]?.toLowerCase() === w.toLowerCase()) calls.push({ to: v, data: encodeFunctionData({ abi: uniVaultAbi, functionName: "claim", args: [id, 0n, 0n] }) }); });
  }
  return keepPaying("Pools.trade / Uniswap Launchpad", w, calls, "https://app.uniswap.org");
}

async function safehood(w: Address): Promise<Finding | null> {
  const [p] = await reads<bigint>([{ address: SAFEHOOD, abi: safehoodAbi, functionName: "creatorPending", args: [w] }]);
  if (!p) return null;
  return finding("Safehood", w, [{ to: SAFEHOOD, data: encodeFunctionData({ abi: safehoodAbi, functionName: "withdraw" }) }], "pending payout", "https://robinhoodchain.blockscout.com/address/" + SAFEHOOD);
}

/** Simulate each call alone and keep only those that pay the wallet (a reverting one would sink the batch). */
export async function keepPaying(platform: string, w: Address, calls: Call[], url: string): Promise<Finding | null> {
  // candidates simulated together (25 per request); a call that reverts or pays nothing is dropped
  const list = calls.slice(0, 60);
  const chunks: Call[][] = [];
  for (let i = 0; i < list.length; i += 25) chunks.push(list.slice(i, i + 25));
  const res = (await pool(chunks, 3, (ch) => simulateEach(w, ch).catch(() => ch.map(() => null)))).flat();
  const keep = list.filter((_, i) => { const g = res[i]; return !!g && [...g.values()].some((v) => v > 0n); });
  return finding(platform, w, keep, `${keep.length} position${keep.length === 1 ? "" : "s"}`, url);
}

export async function launchpads(ctx: Ctx): Promise<ModuleResult> {
  const w = ctx.wallet;
  const notes: string[] = [];
  const results = await Promise.all([
    ["hood.fun", hoodfun], ["Klik", klik], ["Bankr", bankr], ["Trench", trench], ["o1", o1], ["FeeHook", feeHook],
    ["Noxa", noxa], ["LaunchHood", launchHood], ["cc0", cc0], ["WINR", winr], ["Bags", bags], ["UniswapLL", uniLaunchpad], ["Safehood", safehood],
    ["Clanker", clanker], ["Long.xyz", longxyz], ["Bottom.fun", bottomfun], ["RealFun", realfun], ["Flap", flap], ["DYOR.fun", dyorfun], ["ApeStore", apestore],
  ].map(async ([name, fn]) => {
    try {
      const t0 = Date.now(), r = await (fn as (w: Address) => Promise<Finding | null>)(w);
      if (Date.now() - t0 > 5000) notes.push(`${name} took ${Math.round((Date.now() - t0) / 1000)}s`);
      return r;
    }
    catch (e: any) { notes.push(`${name}: ${String(e?.shortMessage || e?.message).slice(0, 80)}`); return null; }
  }));
  return { findings: results.filter((f): f is Finding => !!f), notes };
}
