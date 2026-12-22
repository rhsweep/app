// Sell-route builder: for each token, find the best way to ETH, quote it, and encode a SweepRouter step.
//
// Venues tried (all read-only quotes against live state):
//   - Pons bonding curve (ETH-quoted launches not yet graduated) — sell simulated with a state-override allowance
//   - Uniswap v4: the Pons hook pool of a graduated launch, plus plain ETH pools at the common fee tiers
//   - Uniswap v3: token→WETH at every fee tier, and token→USDG→WETH
//   - Uniswap v2: token→WETH
// Encoding follows the Robinhood Chain Universal Router (v2.1.1 inputs with per-hop min prices; we pass none).
import {
  encodeAbiParameters, encodePacked, keccak256, maxUint256, parseAbi, toHex, type Address, type Hex,
} from "viem";
import { ponsFactory } from "./abis";
import { client, pool, reads, withRetry } from "./chain";
import { PONS, UNI, USDG, WETH, ZERO } from "./config";

export const Venue = { UniversalRouter: 0, PonsCurve: 1, Unwrap: 2 } as const;
export type Step = {
  token: Address; amount: bigint; venue: number; minOut: bigint; commands: Hex; inputs: Hex[]; curve: Address;
};
export type Route = { token: Address; amount: bigint; quoteEth: bigint; via: string; step: Step } | { token: Address; amount: bigint; quoteEth: 0n; via: "none"; step: null; reason: string };

const CONTRACT_BALANCE = 1n << 255n; // UR: use the router's whole balance of the input token
const CMD = { V3_EXACT_IN: 0x00, V2_EXACT_IN: 0x08, V4_SWAP: 0x10 } as const;
const ACT = { SWAP_EXACT_IN_SINGLE: 6, SETTLE: 11, TAKE: 14 } as const;
const V3_FEES = [100, 500, 3000, 10000];
const V4_PLAIN = [[100, 1], [500, 10], [3000, 60], [10000, 200]] as const;

const quoterV3 = parseAbi([
  "function quoteExactInputSingle((address tokenIn,address tokenOut,uint256 amountIn,uint24 fee,uint160 sqrtPriceLimitX96) params) returns (uint256 amountOut,uint160,uint32,uint256)",
  "function quoteExactInput(bytes path,uint256 amountIn) returns (uint256 amountOut,uint160[],uint32[],uint256)",
]);
const quoterV4 = parseAbi([
  "struct PoolKey { address currency0; address currency1; uint24 fee; int24 tickSpacing; address hooks; }",
  "struct QuoteExactSingleParams { PoolKey poolKey; bool zeroForOne; uint128 exactAmount; bytes hookData; }",
  "function quoteExactInputSingle(QuoteExactSingleParams params) returns (uint256 amountOut, uint256 gasEstimate)",
]);
const v2Router = parseAbi(["function getAmountsOut(uint256 amountIn, address[] path) view returns (uint256[] amounts)"]);
const curveAbi = parseAbi(["function sell(uint256 amountIn, uint256 minOut, address to) returns (uint256)"]);

type Key = { currency0: Address; currency1: Address; fee: number; tickSpacing: number; hooks: Address };
type Cand = { via: string; out: bigint; build: (minOut: bigint) => Step };

/**
 * @param router   SweepRouter address (Universal Router outputs are sent there)
 * @param owner    wallet that holds the tokens (needed to simulate Pons curve sells)
 * @param slippageBps  minOut = quote × (1 − slippage)
 */
export async function buildRoutes(router: Address, owner: Address, items: { token: Address; amount: bigint }[], slippageBps = 300): Promise<Route[]> {
  const launches = await reads<any>(items.map((x) => ({ address: PONS.factories[0], abi: ponsFactory, functionName: "getLaunchedToken", args: [x.token] })));
  const [hook] = await reads<Address>([{ address: PONS.factories[0], abi: ponsFactory, functionName: "memeHook" }]);
  const taxes = await sellTaxes(items.map((x) => x.token));

  const deadline = Date.now() + 40_000;
  return pool(items, 4, async (x) => {
    if (Date.now() > deadline) return { token: x.token.toLowerCase() as Address, amount: x.amount, quoteEth: 0n, via: "none", step: null, reason: "quote timed out" };
    return Promise.race([one(x), new Promise<Route>((r) => setTimeout(() => r({ token: x.token.toLowerCase() as Address, amount: x.amount, quoteEth: 0n, via: "none", step: null, reason: "quote timed out" }), Math.max(1_000, deadline - Date.now())))]);
  });

  async function one(x: { token: Address; amount: bigint }): Promise<Route> {
    const i = items.indexOf(x);
    const token = x.token.toLowerCase() as Address;
    if (token === WETH.toLowerCase()) {
      return { token, amount: x.amount, quoteEth: x.amount, via: "unwrap", step: mkStep(token, x.amount, Venue.Unwrap, x.amount, "0x", [], ZERO) };
    }
    const cands: Cand[] = [];
    const l = launches[i];
    const tries: Promise<void>[] = [];

    // Pons curve (not graduated, ETH-quoted)
    // GraduationPhase: 0 = trading on the curve, 2 = graduated to its Uniswap v4 pool (1 = in between)
    if (l?.exists && Number(l.phase) === 0 && l.pairToken.toLowerCase() === ZERO) {
      tries.push(curveQuote(owner, token, l.curve, x.amount).then((out) => {
        if (out > 0n) cands.push({ via: "pons-curve", out, build: (m) => mkStep(token, x.amount, Venue.PonsCurve, m, "0x", [], l.curve) });
      }));
    }
    // Pons launch that graduated to its v4 hook pool
    if (l?.exists && Number(l.phase) === 2 && hook) {
      const pair = (l.pairToken as string).toLowerCase() as Address;
      const [c0, c1] = pair < token ? [pair, token] : [token, pair];
      const key: Key = { currency0: c0, currency1: c1, fee: Number(l.poolFee), tickSpacing: Number(l.tickSpacing), hooks: hook };
      const zf1 = c0 === token;
      tries.push((async () => {
        const mid = await v4Quote(key, zf1, x.amount);
        if (mid <= 0n) return;
        if (pair === ZERO) { cands.push({ via: "v4 pons-hook", out: mid, build: (m) => v4Step(router, token, x.amount, [{ key, zeroForOne: zf1 }], m) }); return; }
        // two hops: token → pair (Pons pool), then pair → ETH on its best venue
        const second = (await directLegs(pair, mid)).sort((a, b) => (b.out > a.out ? 1 : -1))[0];
        if (!second) return;
        cands.push({ via: `v4 pons-hook → ${second.via}`, out: second.out, build: (m) => twoHopStep(router, token, x.amount, { key, zeroForOne: zf1 }, pair, second, m) });
      })());
    }
    tries.push(directLegs(token, x.amount).then((legs) => {
      for (const leg of legs) cands.push({ via: leg.via, out: leg.out, build: (m) => legStep(router, token, x.amount, leg, m) });
    }));
    await Promise.all(tries);
    if (!cands.length) return { token, amount: x.amount, quoteEth: 0n, via: "none", step: null, reason: "no route to ETH" };
    const best = cands.sort((a, b) => (b.out > a.out ? 1 : -1))[0];
    // a token that taxes sells delivers less to the pool than the quote assumed
    const tax = taxes.get(token) ?? 0;
    if (tax >= 5_000) return { token, amount: x.amount, quoteEth: 0n, via: "none", step: null, reason: `sell tax ${tax / 100}%` };
    const expected = (best.out * BigInt(10_000 - tax)) / 10_000n;
    const minOut = (expected * BigInt(10_000 - slippageBps)) / 10_000n;
    return { token, amount: x.amount, quoteEth: expected, via: best.via + (tax ? ` (tax ${tax / 100}%)` : ""), step: best.build(minOut) };
  }
}

type Leg =
  | { kind: "v4"; via: string; out: bigint; key: Key; zeroForOne: boolean }
  | { kind: "v3"; via: string; out: bigint; path: Hex }
  | { kind: "v2"; via: string; out: bigint };

/** Every single venue from `token` straight to ETH/WETH that quotes above zero — all quoted in one multicall. */
async function directLegs(token: Address, amount: bigint): Promise<Leg[]> {
  const t = token.toLowerCase() as Address;
  const plan: { leg: (out: bigint) => Leg; call: any }[] = [];
  if (amount < 1n << 128n) for (const [fee, ts] of V4_PLAIN) {
    const key: Key = { currency0: ZERO, currency1: t, fee, tickSpacing: ts, hooks: ZERO };
    plan.push({ leg: (out) => ({ kind: "v4", via: `v4 ${fee}`, out, key, zeroForOne: false }),
      call: { address: UNI.v4Quoter, abi: quoterV4, functionName: "quoteExactInputSingle", args: [{ poolKey: key, zeroForOne: false, exactAmount: amount, hookData: "0x" }] } });
  }
  const paths: [string, Hex][] = V3_FEES.map((fee) => [`v3 ${fee}`, encodePacked(["address", "uint24", "address"], [t, fee, WETH])]);
  if (t !== USDG.toLowerCase()) for (const fee of [500, 3000, 10000]) paths.push([`v3 ${fee}→USDG`, encodePacked(["address", "uint24", "address", "uint24", "address"], [t, fee, USDG, 100, WETH])]);
  for (const [via, path] of paths) plan.push({ leg: (out) => ({ kind: "v3", via, out, path }), call: { address: UNI.v3Quoter, abi: quoterV3, functionName: "quoteExactInput", args: [path, amount] } });
  plan.push({ leg: (out) => ({ kind: "v2", via: "v2", out }), call: { address: UNI.v2Router, abi: v2Router, functionName: "getAmountsOut", args: [amount, [t, WETH]] } });
  let res: any[];
  try {
    res = await withRetry(() => client.multicall({ contracts: plan.map((p) => p.call), allowFailure: true }) as Promise<any[]>);
  } catch { return []; }
  const legs: Leg[] = [];
  res.forEach((r, i) => {
    if (r?.status !== "success") return;
    const v = r.result;
    const out: bigint = plan[i].call.functionName === "getAmountsOut" ? v[1] : v[0];
    if (typeof out === "bigint" && out > 0n) legs.push(plan[i].leg(out));
  });
  return legs;
}

function legStep(router: Address, token: Address, amount: bigint, leg: Leg, minOut: bigint): Step {
  if (leg.kind === "v4") return v4Step(router, token, amount, [{ key: leg.key, zeroForOne: leg.zeroForOne }], minOut);
  if (leg.kind === "v3") return v3Step(router, token, amount, leg.path, minOut);
  return v2Step(router, token, amount, minOut);
}

/** minTotalOut for SweepRouter.sweep: what the user must at least receive after the fee. */
export function minTotal(routes: Route[], feeBps = 50): bigint {
  const sum = routes.reduce((s, r) => s + (r.step ? r.step.minOut : 0n), 0n);
  return sum - (sum * BigInt(feeBps)) / 10_000n;
}

/** Sell tax in bps from GoPlus (0 when unknown). */
async function sellTaxes(tokens: Address[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  for (let i = 0; i < tokens.length; i += 20) {
    const part = tokens.slice(i, i + 20).map((t) => t.toLowerCase());
    try {
      const r = await fetch(`https://api.gopluslabs.io/api/v1/token_security/4663?contract_addresses=${part.join(",")}`, { signal: AbortSignal.timeout(12_000) });
      const d: any = await r.json();
      for (const [t, v] of Object.entries<any>(d.result || {})) {
        const tax = Math.round(Number(v.sell_tax || 0) * 10_000);
        if (tax > 0) out.set(t.toLowerCase(), Math.min(tax, 10_000));
      }
    } catch { /* optional */ }
  }
  return out;
}

// ------------------------------------------------------------------ quotes (eth_call; failures = no route)

async function v3Quote(path: Hex, amountIn: bigint): Promise<bigint> {
  try {
    const r = await withRetry(() => client.simulateContract({ address: UNI.v3Quoter, abi: quoterV3, functionName: "quoteExactInput", args: [path, amountIn] }));
    return r.result[0];
  } catch { return 0n; }
}
async function v4Quote(key: Key, zeroForOne: boolean, amountIn: bigint): Promise<bigint> {
  if (amountIn >= 1n << 128n) return 0n;
  try {
    const r = await withRetry(() => client.simulateContract({
      address: UNI.v4Quoter, abi: quoterV4, functionName: "quoteExactInputSingle",
      args: [{ poolKey: key, zeroForOne, exactAmount: amountIn, hookData: "0x" }],
    }));
    return r.result[0];
  } catch { return 0n; }
}
async function v2Quote(token: Address, amountIn: bigint): Promise<bigint> {
  try {
    const r = await withRetry(() => client.readContract({ address: UNI.v2Router, abi: v2Router, functionName: "getAmountsOut", args: [amountIn, [token, WETH]] }));
    return r[1];
  } catch { return 0n; }
}
/** Pons launch tokens use the OpenZeppelin ERC-20 layout (balances slot 0, allowances slot 1). */
async function curveQuote(owner: Address, token: Address, curve: Address, amountIn: bigint): Promise<bigint> {
  try {
    const inner = keccak256(encodeAbiParameters([{ type: "address" }, { type: "uint256" }], [owner, 1n]));
    const slot = keccak256(encodeAbiParameters([{ type: "address" }, { type: "bytes32" }], [curve, inner]));
    const r = await withRetry(() => client.simulateContract({
      address: curve, abi: curveAbi, functionName: "sell", args: [amountIn, 0n, owner], account: owner,
      stateOverride: [{ address: token, stateDiff: [{ slot, value: toHex(maxUint256, { size: 32 }) }] }],
    }));
    return r.result;
  } catch { return 0n; }
}

// ------------------------------------------------------------------ step encoding (UR v2.1.1)

const mkStep = (token: Address, amount: bigint, venue: number, minOut: bigint, commands: Hex, inputs: Hex[], curve: Address): Step =>
  ({ token, amount, venue, minOut, commands, inputs, curve });

function v3Step(router: Address, token: Address, amount: bigint, path: Hex, minOut: bigint): Step {
  const input = encodeAbiParameters(
    [{ type: "address" }, { type: "uint256" }, { type: "uint256" }, { type: "bytes" }, { type: "bool" }, { type: "uint256[]" }],
    [router, CONTRACT_BALANCE, minOut, path, false, []],
  );
  return mkStep(token, amount, Venue.UniversalRouter, minOut, toHex(new Uint8Array([CMD.V3_EXACT_IN])), [input], ZERO);
}
function v2Step(router: Address, token: Address, amount: bigint, minOut: bigint): Step {
  const input = encodeAbiParameters(
    [{ type: "address" }, { type: "uint256" }, { type: "uint256" }, { type: "address[]" }, { type: "bool" }, { type: "uint256[]" }],
    [router, CONTRACT_BALANCE, minOut, [token, WETH], false, []],
  );
  return mkStep(token, amount, Venue.UniversalRouter, minOut, toHex(new Uint8Array([CMD.V2_EXACT_IN])), [input], ZERO);
}
type Hop = { key: Key; zeroForOne: boolean };
const SWAP_SINGLE = [{ type: "tuple", components: [
  { name: "poolKey", type: "tuple", components: [
    { name: "currency0", type: "address" }, { name: "currency1", type: "address" }, { name: "fee", type: "uint24" },
    { name: "tickSpacing", type: "int24" }, { name: "hooks", type: "address" }] },
  { name: "zeroForOne", type: "bool" }, { name: "amountIn", type: "uint128" }, { name: "amountOutMinimum", type: "uint128" },
  { name: "minHopPriceX36", type: "uint256" }, { name: "hookData", type: "bytes" }] }] as const;
const outOf = (h: Hop) => (h.zeroForOne ? h.key.currency1 : h.key.currency0);
const ADDRESS_THIS = "0x0000000000000000000000000000000000000002" as Address; // UR ActionConstants

/**
 * One V4_SWAP: hop 1 swaps `amount` of `token`; a second hop (if any) swaps hop 1's whole output
 * (amountIn 0 = the open credit). Then SETTLE the token from the UR's own balance and TAKE the
 * final currency to `recipient`.
 */
function v4Input(token: Address, amount: bigint, hops: Hop[], minOut: bigint, recipient: Address): Hex {
  // SETTLE first with CONTRACT_BALANCE: pays the pool manager with everything the Universal Router
  // received (so transfer-tax tokens still work), which leaves a credit; each swap then spends the
  // open credit (amountIn 0). Finally TAKE the output currency to `recipient`.
  const actions: number[] = [ACT.SETTLE];
  const params: Hex[] = [encodeAbiParameters([{ type: "address" }, { type: "uint256" }, { type: "bool" }], [token, CONTRACT_BALANCE, false])];
  hops.forEach((h, i) => {
    actions.push(ACT.SWAP_EXACT_IN_SINGLE);
    params.push(encodeAbiParameters(SWAP_SINGLE, [{
      poolKey: h.key, zeroForOne: h.zeroForOne, amountIn: 0n,
      amountOutMinimum: i === hops.length - 1 ? minOut : 0n, minHopPriceX36: 0n, hookData: "0x",
    }]));
  });
  actions.push(ACT.TAKE);
  params.push(encodeAbiParameters([{ type: "address" }, { type: "address" }, { type: "uint256" }], [outOf(hops[hops.length - 1]), recipient, 0n]));
  void amount;
  return encodeAbiParameters([{ type: "bytes" }, { type: "bytes[]" }], [toHex(new Uint8Array(actions)), params]);
}

function v4Step(router: Address, token: Address, amount: bigint, hops: Hop[], minOut: bigint): Step {
  return mkStep(token, amount, Venue.UniversalRouter, minOut, toHex(new Uint8Array([CMD.V4_SWAP])), [v4Input(token, amount, hops, minOut, router)], ZERO);
}


/** Pons pool hop (v4), then the pair token's best leg to ETH. */
function twoHopStep(router: Address, token: Address, amount: bigint, first: Hop, pair: Address, second: Leg, minOut: bigint): Step {
  if (second.kind === "v4") return v4Step(router, token, amount, [first, { key: second.key, zeroForOne: second.zeroForOne }], minOut);
  // v4 hop leaves the pair token inside the Universal Router, then a v3/v2 swap spends all of it
  const a = v4Input(token, amount, [first], 0n, ADDRESS_THIS);
  const b = second.kind === "v3"
    ? encodeAbiParameters([{ type: "address" }, { type: "uint256" }, { type: "uint256" }, { type: "bytes" }, { type: "bool" }, { type: "uint256[]" }], [router, CONTRACT_BALANCE, minOut, second.path, false, []])
    : encodeAbiParameters([{ type: "address" }, { type: "uint256" }, { type: "uint256" }, { type: "address[]" }, { type: "bool" }, { type: "uint256[]" }], [router, CONTRACT_BALANCE, minOut, [pair, WETH], false, []]);
  const cmd = second.kind === "v3" ? CMD.V3_EXACT_IN : CMD.V2_EXACT_IN;
  return mkStep(token, amount, Venue.UniversalRouter, minOut, toHex(new Uint8Array([CMD.V4_SWAP, cmd])), [a, b], ZERO);
}
