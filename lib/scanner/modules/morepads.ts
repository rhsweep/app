// More Robinhood Chain launchpads: Clanker, Long.xyz (Doppler), Bottom.fun, RealFun, Flap, DYOR.fun, ApeStore.
// Launches are found from the wallet's own launch transactions (one explorer lookup, then receipts) and, where the
// launchpad indexes the creator, from its events. Every claim is simulated from the wallet and kept only if it pays.
import { decodeEventLog, encodeAbiParameters, encodeFunctionData, keccak256, parseAbi, parseAbiItem, toEventSelector, type Address, type Hex, type Log } from "viem";
import { addrFromTopic, logsAll, ownTxLogs, pool, reads, topicAddr } from "../chain";
import { USDG, WETH, ZERO } from "../config";
import type { Finding } from "../types";
import { finding, keepPaying, simulateGains } from "./launchpads";

type Call = { to: Address; data: Hex };
const lc = (a: string) => a.toLowerCase();
const uniq = <T,>(xs: T[]) => [...new Set(xs)];
const TRANSFER = toEventSelector(parseAbiItem("event Transfer(address indexed from, address indexed to, uint256 value)"));
const ZERO_TOPIC = topicAddr(ZERO).toLowerCase();
const from = (logs: Log[] | null, address: string, topic0: Hex) => (logs ?? []).filter((l) => lc(l.address) === lc(address) && lc(l.topics[0] ?? "") === lc(topic0));
/** Tokens minted (Transfer from the zero address) in the given logs. */
const mintedTokens = (logs: Log[] | null) => uniq((logs ?? []).filter((l) => l.topics[0] === TRANSFER && lc(l.topics[1] ?? "") === ZERO_TOPIC).map((l) => lc(l.address))) as Address[];
/** Drops claims worth under 10 cents (when every amount has a price): not worth the gas or the signatures. */
const worth = (f: Finding | null) => (f && f.amounts.every((a) => a.usd != null) && (f.usd ?? 0) < 0.1 ? null : f);
const word = (data: Hex, i: number) => `0x${data.slice(2 + 64 * i + 24, 2 + 64 * (i + 1))}`.toLowerCase() as Address;

// ---------------------------------------------------------------- Clanker (v4: LP locker + fee locker)
const CLANKER = "0xd3f2cc1731b7fd17f28798835c2e02f0a1839a94" as Address;
const clankerCreated = parseAbiItem("event TokenCreated(address msgSender, address indexed tokenAddress, address indexed tokenAdmin, string tokenImage, string tokenName, string tokenSymbol, string tokenMetadata, string tokenContext, int24 startingTick, address poolHook, bytes32 poolId, address pairedToken, address locker, address mevModule, uint256 extensionsSupply, address[] extensions)");
const CLANKER_CREATED = toEventSelector(clankerCreated);
const clankerAbi = parseAbi(["function feeLocker() view returns (address)", "function collectRewards(address token)", "function claim(address feeOwner, address token)"]);

export async function clanker(w: Address): Promise<Finding | null> {
  const [byAdmin, own] = await Promise.all([
    logsAll([CLANKER_CREATED, null, topicAddr(w)], CLANKER).catch(() => [] as Log[]),
    ownTxLogs(w, [CLANKER]),
  ]);
  const launches = new Map<string, { token: Address; locker: Address; paired: Address }>();
  for (const l of [...byAdmin, ...from(own, CLANKER, CLANKER_CREATED)]) {
    try {
      const e: any = decodeEventLog({ abi: [clankerCreated], data: l.data, topics: l.topics as any });
      launches.set(lc(e.args.tokenAddress), { token: lc(e.args.tokenAddress) as Address, locker: lc(e.args.locker) as Address, paired: lc(e.args.pairedToken) as Address });
    } catch { /* not this event shape */ }
  }
  const list = [...launches.values()].slice(0, 30);
  if (!list.length) return null;
  // pull each launch's latest LP fees into the fee locker (permissionless), then claim what the wallet is owed
  const lockers = uniq(list.map((x) => x.locker));
  const feeLockers = (await reads<Address>(lockers.map((l) => ({ address: l, abi: clankerAbi, functionName: "feeLocker" })))).map((f) => (f ? lc(f) : null));
  const preAll = list.map((x) => ({ to: x.locker, data: encodeFunctionData({ abi: clankerAbi, functionName: "collectRewards", args: [x.token] }) }));
  const preOk = await pool(preAll, 6, (c) => simulateGains(w, [c]).then((g) => g != null).catch(() => false));
  const pre = preAll.filter((_, i) => preOk[i]);
  const cand: Call[] = uniq(feeLockers.filter(Boolean) as string[]).flatMap((fl) => uniq([lc(WETH), lc(USDG), ...list.flatMap((x) => [x.token, x.paired])])
    .map((t) => ({ to: fl as Address, data: encodeFunctionData({ abi: clankerAbi, functionName: "claim", args: [w, t as Address] }) })));
  const paid = await pool(cand, 6, (c) => simulateGains(w, [...pre, c]).then((g) => !!g && [...g.values()].some((v) => v > 0n)).catch(() => false));
  const claims = cand.filter((_, i) => paid[i]);
  return claims.length ? worth(await finding("Clanker", w, [...pre, ...claims], `${list.length} launch${list.length === 1 ? "" : "es"}`, "https://clanker.world")) : null;
}

// ---------------------------------------------------------------- Long.xyz and other Doppler front-ends
const AIRLOCK = "0xeb7c034704ef8dcd2d32324c1545f62fb4ad0862" as Address;
const LONG_LAUNCHER = "0x22e99278308b393ea1260859b181ad7e78f5eeed" as Address;
const DOPPLER_INIT = "0x4e3468951d49f2eea976ed0d6e75ffcb44a9a544" as Address;
const AIRLOCK_CREATE = toEventSelector(parseAbiItem("event Create(address asset, address indexed numeraire, address initializer, address poolOrHook)"));
const DOPPLER_RELEASE = toEventSelector(parseAbiItem("event Release(bytes32 indexed poolId, address indexed beneficiary, uint256 fees0, uint256 fees1)"));
const dopplerInitAbi = parseAbi([
  "function getState(address asset) view returns (address numeraire, uint256 totalTokensOnBondingCurve, address dopplerHook, bytes graduationDopplerHookCalldata, uint8 status, (address currency0, address currency1, uint24 fee, int24 tickSpacing, address hooks) poolKey, int24 farTick)",
  "function getShares(bytes32 poolId, address beneficiary) view returns (uint256)",
  "function collectFees(bytes32 poolId) returns (uint128 fees0, uint128 fees1)",
]);
const BANKR_API = "https://api.bankr.bot/public/doppler/creator-fees/";

export async function longxyz(w: Address): Promise<Finding | null> {
  const [own, released, bankrIds] = await Promise.all([
    ownTxLogs(w, [LONG_LAUNCHER, AIRLOCK]),
    logsAll([DOPPLER_RELEASE, null, topicAddr(w)], DOPPLER_INIT).catch(() => [] as Log[]),
    // Bankr launches are claimed under Bankr; leave them out here
    fetch(BANKR_API + lc(w), { signal: AbortSignal.timeout(15_000) }).then((r) => (r.ok ? r.json() : { tokens: [] })).then((d: any) => new Set((d.tokens || []).map((t: any) => lc(String(t.poolId))))).catch(() => new Set<string>()),
  ]);
  const ids = new Set<string>(released.map((l) => lc(l.topics[1] as string)));
  const assets = from(own, AIRLOCK, AIRLOCK_CREATE).filter((l) => word(l.data, 1) === lc(DOPPLER_INIT)).map((l) => word(l.data, 0));
  const states = await reads<any>(uniq(assets).map((a) => ({ address: DOPPLER_INIT, abi: dopplerInitAbi, functionName: "getState", args: [a] })));
  for (const s of states) {
    const k = s?.[5] ?? s?.poolKey;
    if (!k) continue;
    ids.add(lc(keccak256(encodeAbiParameters(
      [{ type: "address" }, { type: "address" }, { type: "uint24" }, { type: "int24" }, { type: "address" }],
      [k.currency0 ?? k[0], k.currency1 ?? k[1], Number(k.fee ?? k[2]), Number(k.tickSpacing ?? k[3]), k.hooks ?? k[4]],
    ))));
  }
  const pools = [...ids].filter((id) => !bankrIds.has(id)).slice(0, 50) as Hex[];
  if (!pools.length) return null;
  const shares = await reads<bigint>(pools.map((id) => ({ address: DOPPLER_INIT, abi: dopplerInitAbi, functionName: "getShares", args: [id, w] })));
  const calls = pools.filter((_, i) => (shares[i] ?? 0n) > 0n).map((id) => ({ to: DOPPLER_INIT, data: encodeFunctionData({ abi: dopplerInitAbi, functionName: "collectFees", args: [id] }) }));
  return worth(await keepPaying("Long.xyz", w, calls, "https://long.xyz"));
}

// ---------------------------------------------------------------- Bottom.fun (fee router balances)
const BOTTOM_ROUTER = "0x269a728af4c5b4b7231ac198a9ce86bc4011519f" as Address;
const bottomAbi = parseAbi([
  "function creatorBalance(address, address) view returns (uint256)", "function referrerBalance(address, address) view returns (uint256)",
  "function claimCreator(address currency, address to)", "function claimReferrer(address currency, address to)",
]);

export async function bottomfun(w: Address): Promise<Finding | null> {
  const cur = [ZERO, WETH, USDG] as Address[];
  const [cb, rb] = await Promise.all([
    reads<bigint>(cur.map((c) => ({ address: BOTTOM_ROUTER, abi: bottomAbi, functionName: "creatorBalance", args: [w, c] }))),
    reads<bigint>(cur.map((c) => ({ address: BOTTOM_ROUTER, abi: bottomAbi, functionName: "referrerBalance", args: [w, c] }))),
  ]);
  const calls: Call[] = [
    ...cur.flatMap((c, i) => ((cb[i] ?? 0n) > 0n ? [{ to: BOTTOM_ROUTER, data: encodeFunctionData({ abi: bottomAbi, functionName: "claimCreator", args: [c, w] }) }] : [])),
    ...cur.flatMap((c, i) => ((rb[i] ?? 0n) > 0n ? [{ to: BOTTOM_ROUTER, data: encodeFunctionData({ abi: bottomAbi, functionName: "claimReferrer", args: [c, w] }) }] : [])),
  ];
  return calls.length ? worth(await finding("Bottom.fun", w, calls, "creator balance", "https://bottom.fun")) : null;
}

// ---------------------------------------------------------------- RealFun (fee wallet launches)
const REALFUN = "0xa3a71925be892c609ac4be4efe918dc9c35fc5e8" as Address;
const REAL_CREATED = toEventSelector(parseAbiItem("event TokenCreated(uint256 ts, address creator, uint256 nonce, address token, string name, string symbol, string meta)"));
const REAL_PAID = toEventSelector(parseAbiItem("event CreatorFeePaid(address indexed token, address indexed recipient, uint256 tokenAmt, uint256 wethAmt)"));
const realAbi = parseAbi(["function harvestFees(address token) returns (uint256 tokenFee, uint256 wethFee)"]);

export async function realfun(w: Address): Promise<Finding | null> {
  const [own, paid] = await Promise.all([ownTxLogs(w, [REALFUN]), logsAll([REAL_PAID, null, topicAddr(w)], REALFUN).catch(() => [] as Log[])]);
  const tokens = uniq([...from(own, REALFUN, REAL_CREATED).map((l) => word(l.data, 3)), ...paid.map((l) => addrFromTopic(l.topics[1] as Hex)!)]).slice(0, 40);
  const calls = tokens.map((t) => ({ to: REALFUN, data: encodeFunctionData({ abi: realAbi, functionName: "harvestFees", args: [t] }) }));
  return worth(await keepPaying("RealFun", w, calls, "https://real.fun"));
}

// ---------------------------------------------------------------- Flap (portal claims for the token's beneficiary)
const FLAP = "0x26605f322f7ff986f381bb9a6e3f5dab0beaeb09" as Address;
const FLAP_CREATED = toEventSelector(parseAbiItem("event TokenCreated(uint256 ts, address creator, uint256 nonce, address token, string name, string symbol, string meta)"));
const flapAbi = parseAbi(["function claim(address token) returns (uint256, uint256)", "function collectV4Fees(address token)"]);

export async function flap(w: Address): Promise<Finding | null> {
  const own = await ownTxLogs(w, [FLAP]);
  const tokens = uniq([...from(own, FLAP, FLAP_CREATED).map((l) => word(l.data, 3)), ...mintedTokens(own)]).slice(0, 30);
  const calls = tokens.flatMap((t) => [
    { to: FLAP, data: encodeFunctionData({ abi: flapAbi, functionName: "collectV4Fees", args: [t] }) },
    { to: FLAP, data: encodeFunctionData({ abi: flapAbi, functionName: "claim", args: [t] }) },
  ]);
  return worth(await keepPaying("Flap", w, calls, "https://flap.sh"));
}

// ---------------------------------------------------------------- DYOR.fun (locked V3 positions)
const DYOR = "0x80b42aed46d73f47119dc444bea28a9e68f32bf4" as Address;
const DYOR_LOCKER = "0xa8fb5ffb66e8a3a91ef1e18de91432d46aab5871" as Address;
const dyorLaunched = parseAbiItem("event TokenLaunched(address indexed token, address indexed deployer, address indexed dexFactory, address pairToken, address pool, uint256 positionId, uint256 restrictionsEndBlock, uint256 initialBuyAmount, string metadataURI, address feeRecipient)");
const DYOR_LAUNCHED = toEventSelector(dyorLaunched);
const dyorAbi = parseAbi(["function claim(uint256 positionId)"]);

export async function dyorfun(w: Address): Promise<Finding | null> {
  const [own, byDeployer] = await Promise.all([ownTxLogs(w, [DYOR]), logsAll([DYOR_LAUNCHED, null, topicAddr(w)], DYOR).catch(() => [] as Log[])]);
  const ids: bigint[] = [];
  for (const l of [...from(own, DYOR, DYOR_LAUNCHED), ...byDeployer]) {
    try { const e: any = decodeEventLog({ abi: [dyorLaunched], data: l.data, topics: l.topics as any }); ids.push(BigInt(e.args.positionId)); } catch { /* skip */ }
  }
  const calls = uniq(ids).slice(0, 40).map((id) => ({ to: DYOR_LOCKER, data: encodeFunctionData({ abi: dyorAbi, functionName: "claim", args: [id] }) }));
  return worth(await keepPaying("DYOR.fun", w, calls, "https://dyor.fun"));
}

// ---------------------------------------------------------------- ApeStore (launcher-held LP fees)
const APESTORE = "0x6e4910ea5a04376032f6564da9a9e4e88b7a87c1" as Address;
const apeAbi = parseAbi(["function collectFees(address token)"]);

export async function apestore(w: Address): Promise<Finding | null> {
  const tokens = mintedTokens(await ownTxLogs(w, [APESTORE])).filter((t) => t !== lc(WETH)).slice(0, 30);
  const calls = tokens.map((t) => ({ to: APESTORE, data: encodeFunctionData({ abi: apeAbi, functionName: "collectFees", args: [t] }) }));
  return worth(await keepPaying("ApeStore", w, calls, "https://ape.store"));
}
