// Liquidity a wallet left in Uniswap pools on Robinhood Chain, withdrawable to the wallet.
//  v3: positions from the NonfungiblePositionManager with liquidity left; decreaseLiquidity simulated as the owner
//      gives the exact principal it would return.
//  v4: positions from the PositionManager; principal from the pool price and the position's range (TickMath).
//  v2: LP tokens (UNI-V2) the wallet holds; share of the pair's reserves. Withdrawn by sending the LP tokens to the
//      pair and calling burn(wallet) — no approval needed.
// Fees are not counted here (the Uniswap fees row has them); withdrawing collects them too.
import { decodeFunctionResult, encodeAbiParameters, encodeFunctionData, keccak256, parseAbi, parseAbiItem, toEventSelector, type Address } from "viem";
import { uniV3Npm, uniV4 } from "../abis";
import { client, logsAll, nftIdsReceived, reads, topicAddr, withRetry } from "../chain";
import { UNI, ZERO } from "../config";
import { amounts, sumUsd } from "../tokens";
import type { Amount, Ctx, Finding, ModuleResult } from "../types";

const TRANSFER = toEventSelector(parseAbiItem("event Transfer(address indexed from, address indexed to, uint256 indexed tokenId)"));
const npm = parseAbi([
  "struct DecreaseLiquidityParams { uint256 tokenId; uint128 liquidity; uint256 amount0Min; uint256 amount1Min; uint256 deadline; }",
  "function decreaseLiquidity(DecreaseLiquidityParams params) payable returns (uint256 amount0, uint256 amount1)",
]);
const stateView = parseAbi(["function getSlot0(bytes32 poolId) view returns (uint160 sqrtPriceX96, int24 tick, uint24 protocolFee, uint24 lpFee)"]);
const pair = parseAbi([
  "function token0() view returns (address)", "function token1() view returns (address)", "function factory() view returns (address)",
  "function getReserves() view returns (uint112, uint112, uint32)", "function totalSupply() view returns (uint256)",
]);
const int24 = (v: bigint) => { const x = Number(v & 0xffffffn); return x >= 0x800000 ? x - 0x1000000 : x; };
const SLIP = 300n; // 3%: the withdrawal reverts if the pool moved more than this since the scan

// ------------------------------------------------------------------ Uniswap TickMath (bigint port)
const Q32 = 1n << 32n, Q96 = 1n << 96n, MAXU = (1n << 256n) - 1n;
const C: [number, bigint][] = [
  [0x2, 0xfff97272373d413259a46990580e213an], [0x4, 0xfff2e50f5f656932ef12357cf3c7fdccn], [0x8, 0xffe5caca7e10e4e61c3624eaa0941cd0n],
  [0x10, 0xffcb9843d60f6159c9db58835c926644n], [0x20, 0xff973b41fa98c081472e6896dfb254c0n], [0x40, 0xff2ea16466c96a3843ec78b326b52861n],
  [0x80, 0xfe5dee046a99a2a811c461f1969c3053n], [0x100, 0xfcbe86c7900a88aedcffc83b479aa3a4n], [0x200, 0xf987a7253ac413176f2b074cf7815e54n],
  [0x400, 0xf3392b0822b70005940c7a398e4b70f3n], [0x800, 0xe7159475a2c29b7443b29c7fa6e889d9n], [0x1000, 0xd097f3bdfd2022b8845ad8f792aa5825n],
  [0x2000, 0xa9f746462d870fdf8a65dc1f90e061e5n], [0x4000, 0x70d869a156d2a1b890bb3df62baf32f7n], [0x8000, 0x31be135f97d08fd981231505542fcfa6n],
  [0x10000, 0x9aa508b5b7a84e1c677de54f3e99bc9n], [0x20000, 0x5d6af8dedb81196699c329225ee604n], [0x40000, 0x2216e584f5fa1ea926041bedfe98n],
  [0x80000, 0x48a170391f7dc42444e8fa2n],
];
export function sqrtAtTick(tick: number): bigint {
  const abs = Math.abs(tick);
  let r = abs & 1 ? 0xfffcb933bd6fad37aa2d162d1a594001n : 1n << 128n;
  for (const [bit, k] of C) if (abs & bit) r = (r * k) >> 128n;
  if (tick > 0) r = MAXU / r;
  return (r >> 32n) + (r % Q32 === 0n ? 0n : 1n);
}
export function amountsFor(sqrtP: bigint, tickLower: number, tickUpper: number, L: bigint): [bigint, bigint] {
  const a = sqrtAtTick(tickLower), b = sqrtAtTick(tickUpper);
  if (sqrtP <= a) return [((L << 96n) * (b - a)) / b / a, 0n];
  if (sqrtP < b) return [((L << 96n) * (b - sqrtP)) / b / sqrtP, (L * (sqrtP - a)) / Q96];
  return [0n, (L * (b - a)) / Q96];
}
const minOf = (x: bigint) => (x * (10_000n - SLIP)) / 10_000n;

export async function lp(ctx: Ctx): Promise<ModuleResult> {
  const w = ctx.wallet;
  const findings: Finding[] = [];
  const notes: string[] = [];

  // ---- v3 ----
  const [count] = await reads<bigint>([{ address: UNI.v3Npm, abi: uniV3Npm, functionName: "balanceOf", args: [w] }]);
  const n = Math.min(Number(count ?? 0n), 200);
  if (n > 0) {
    const ids = (await reads<bigint>(Array.from({ length: n }, (_, i) => ({ address: UNI.v3Npm, abi: uniV3Npm, functionName: "tokenOfOwnerByIndex", args: [w, BigInt(i)] })))).filter((x): x is bigint => x != null);
    const pos = await reads<any>(ids.map((id) => ({ address: UNI.v3Npm, abi: uniV3Npm, functionName: "positions", args: [id] })));
    const live = ids.map((id, i) => ({ id, p: pos[i] })).filter((x) => x.p && (x.p[7] as bigint) > 0n);
    if (live.length) {
      const deadline = BigInt(Math.floor(Date.now() / 1000) + 3600);
      const res: any = await withRetry(() => client.request({
        method: "eth_simulateV1" as any,
        params: [{ blockStateCalls: live.map((x) => ({ calls: [{ from: w, to: UNI.v3Npm, data: encodeFunctionData({ abi: npm, functionName: "decreaseLiquidity", args: [{ tokenId: x.id, liquidity: x.p[7], amount0Min: 0n, amount1Min: 0n, deadline }] }) }] })) }, "latest"] as any,
      })).catch(() => null);
      for (let i = 0; i < live.length; i++) {
        const c = res?.[i]?.calls?.[0];
        if (!c || c.status !== "0x1") { notes.push(`v3 #${live[i].id} withdraw simulation failed`); continue; }
        const [a0, a1] = decodeFunctionResult({ abi: npm, functionName: "decreaseLiquidity", data: c.returnData }) as readonly [bigint, bigint];
        const x = live[i];
        const a = await amounts([{ token: x.p[2] as Address, raw: a0 }, { token: x.p[3] as Address, raw: a1 }].filter((r) => r.raw > 0n));
        if (!a.length) continue;
        const outOfRange = a0 === 0n || a1 === 0n;
        findings.push({
          kind: "lp_position", title: `Liquidity in Uniswap v3 position #${x.id}`, amounts: a, usd: sumUsd(a), status: "ready",
          action: `Withdraw all liquidity to your wallet${outOfRange ? " · out of range, earning nothing" : ""}`,
          ref: { version: "v3", tokenId: x.id.toString(), outOfRange },
          data: { version: "v3", tokenId: x.id.toString(), liquidity: (x.p[7] as bigint).toString(), min0: minOf(a0).toString(), min1: minOf(a1).toString() },
        });
      }
    }
  }

  // ---- v4 ----
  const viaIndex = await nftIdsReceived(w, UNI.v4PositionManager);
  const pmLogs = viaIndex ? [] : await logsAll([TRANSFER, null, topicAddr(w)], UNI.v4PositionManager).catch(() => []);
  const candidates = viaIndex ?? [...new Set(pmLogs.filter((l) => l.topics.length === 4).map((l) => BigInt(l.topics[3] as string)))];
  if (candidates.length) {
    const owners = await reads<Address>(candidates.map((id) => ({ address: UNI.v4PositionManager, abi: uniV4, functionName: "ownerOf", args: [id] })));
    const held = candidates.filter((_, i) => owners[i]?.toLowerCase() === w.toLowerCase()).slice(0, 200);
    const [info, liq] = await Promise.all([
      reads<any>(held.map((id) => ({ address: UNI.v4PositionManager, abi: uniV4, functionName: "getPoolAndPositionInfo", args: [id] }))),
      reads<bigint>(held.map((id) => ({ address: UNI.v4PositionManager, abi: uniV4, functionName: "getPositionLiquidity", args: [id] }))),
    ]);
    const pos = held.map((id, i) => {
      if (!info[i] || !liq[i]) return null;
      const [key, packed] = info[i] as [any, bigint];
      const poolId = keccak256(encodeAbiParameters([{ type: "address" }, { type: "address" }, { type: "uint24" }, { type: "int24" }, { type: "address" }], [key.currency0, key.currency1, key.fee, key.tickSpacing, key.hooks]));
      return { id, key, poolId, L: liq[i] as bigint, lo: int24(packed >> 8n), hi: int24(packed >> 32n) };
    }).filter((x): x is NonNullable<typeof x> => !!x && x.L > 0n);
    const slots = await reads<any>(pos.map((x) => ({ address: UNI.v4StateView, abi: stateView, functionName: "getSlot0", args: [x.poolId] })));
    for (let i = 0; i < pos.length; i++) {
      const x = pos[i], s = slots[i];
      if (!s || !s[0]) continue;
      const [a0, a1] = amountsFor(s[0] as bigint, x.lo, x.hi, x.L);
      const a = await amounts([{ token: x.key.currency0 as Address, raw: a0 }, { token: x.key.currency1 as Address, raw: a1 }].filter((r) => r.raw > 0n));
      if (!a.length) continue;
      const hooked = x.key.hooks.toLowerCase() !== ZERO;
      const outOfRange = a0 === 0n || a1 === 0n;
      findings.push({
        kind: "lp_position", title: `Liquidity in Uniswap v4 position #${x.id}`, amounts: a, usd: sumUsd(a), status: hooked ? "estimate" : "ready",
        action: `Withdraw all liquidity to your wallet${outOfRange ? " · out of range, earning nothing" : ""}`,
        detail: hooked ? "This pool uses a hook, which can change what a withdrawal returns." : undefined,
        ref: { version: "v4", tokenId: x.id.toString(), outOfRange, hooks: hooked ? x.key.hooks : null },
        data: { version: "v4", tokenId: x.id.toString(), liquidity: x.L.toString(), min0: (hooked ? 0n : minOf(a0)).toString(), min1: (hooked ? 0n : minOf(a1)).toString(), currency0: x.key.currency0, currency1: x.key.currency1 },
      });
    }
  }
  // dust-sized positions are not worth a withdrawal's gas; the rest become one row per Uniswap version
  return { findings: mergeLp(findings.filter((f) => (f.usd ?? 0) >= 1)), notes };
}

function mergeLp(fs: Finding[]): Finding[] {
  const out: Finding[] = [];
  for (const version of ["v3", "v4"]) {
    const group = fs.filter((f) => f.ref?.version === version);
    if (!group.length) continue;
    const by = new Map<string, Amount>();
    for (const a of group.flatMap((f) => f.amounts)) {
      const cur = by.get(a.token);
      if (!cur) { by.set(a.token, { ...a }); continue; }
      cur.raw = (BigInt(cur.raw) + BigInt(a.raw)).toString(); cur.amount += a.amount;
      cur.usd = cur.usd == null || a.usd == null ? null : Math.round((cur.usd + a.usd) * 100) / 100;
    }
    const amts = [...by.values()].sort((a, b) => (b.usd ?? 0) - (a.usd ?? 0));
    const idle = group.filter((f) => f.ref?.outOfRange).length;
    const one = group.length === 1;
    out.push({
      kind: "lp_position", title: one ? group[0].title : `Liquidity in ${group.length} Uniswap ${version} positions`, amounts: amts, usd: sumUsd(amts),
      status: group.some((f) => f.status === "estimate") ? "estimate" : "ready",
      action: `Withdraw all liquidity to your wallet${idle ? ` · ${one ? "out of range" : `${idle} out of range`}, earning nothing` : ""}`,
      detail: group.find((f) => f.detail)?.detail,
      ref: { version, tokenIds: group.map((f) => f.ref?.tokenId).join(",") },
      data: { version, positions: group.map((f) => f.data) },
    });
  }
  return out;
}

/** v2 LP tokens found among the wallet's tokens (they have no market price, so the wallet module files them as
 *  junk or holdings): moved out of there into a withdrawable lp_position row each. */
export async function v2Positions(w: Address, findings: Finding[]): Promise<Finding[]> {
  const cands = findings.filter((f) => f.kind === "junk" || f.kind === "holding" || f.kind === "dust").flatMap((f) => f.amounts.map((a) => ({ f, a })))
    .filter(({ a }) => /^(UNI-V2|.*-LP|LP)$/i.test(a.symbol) && BigInt(a.raw) > 0n).slice(0, 40);
  if (!cands.length) return findings;
  const meta = await reads<any>(cands.flatMap(({ a }) => ["factory", "token0", "token1", "getReserves", "totalSupply"].map((fn) => ({ address: a.token, abi: pair, functionName: fn }))));
  const out: Finding[] = [];
  const moved = new Set<string>();
  for (let i = 0; i < cands.length; i++) {
    const [fac, t0, t1, res, ts] = meta.slice(i * 5, i * 5 + 5);
    if (!fac || String(fac).toLowerCase() !== UNI.v2Factory.toLowerCase() || !res || !ts || ts === 0n) continue;
    const raw = BigInt(cands[i].a.raw);
    const a0 = (raw * (res[0] as bigint)) / (ts as bigint), a1 = (raw * (res[1] as bigint)) / (ts as bigint);
    const a = await amounts([{ token: t0 as Address, raw: a0 }, { token: t1 as Address, raw: a1 }].filter((r) => r.raw > 0n));
    if (!a.length || (sumUsd(a) ?? 0) < 1) continue;
    moved.add(cands[i].a.token.toLowerCase());
    out.push({
      kind: "lp_position", title: `Liquidity in a Uniswap v2 pool (${a.map((x) => x.symbol).join("/")})`, amounts: a, usd: sumUsd(a), status: "ready",
      action: "Withdraw your share of the pool to your wallet",
      ref: { version: "v2", pair: cands[i].a.token },
      data: { version: "v2", pair: cands[i].a.token, raw: raw.toString() },
    });
  }
  if (!moved.size) return findings;
  const rest = findings.map((f) => {
    if (!["junk", "holding", "dust"].includes(f.kind)) return f;
    const keep = f.amounts.filter((a) => !moved.has(a.token.toLowerCase()));
    if (keep.length === f.amounts.length) return f;
    return keep.length ? { ...f, amounts: keep, usd: f.usd == null ? null : sumUsd(keep as Amount[]), title: f.title.replace(/^\d+/, String(keep.length)) } : null;
  }).filter(Boolean) as Finding[];
  return [...rest, ...out];
}
