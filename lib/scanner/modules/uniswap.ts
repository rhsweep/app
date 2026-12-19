// Uniswap v3 + v4 position fees.
//  v3: positions enumerated from the NonfungiblePositionManager; collect() simulated as the owner, which
//      returns exactly what a collect would pay (fees + tokens left in a closed position).
//  v4: positions found from ERC-721 transfers into the wallet (v4 PositionManager is not enumerable), then
//      fees = (feeGrowthInside now - at last touch) × liquidity / 2^128 from StateView. A hook can change
//      what a position is paid, so v4 rows on hooked pools are marked as estimates.
import { decodeFunctionResult, encodeAbiParameters, encodeFunctionData, keccak256, maxUint128, parseAbiItem, toEventSelector, type Address } from "viem";
import { uniV3Npm, uniV4 } from "../abis";
import { client, logsAll, nftIdsReceived, reads, topicAddr, withRetry } from "../chain";

const TRANSFER = toEventSelector(parseAbiItem("event Transfer(address indexed from, address indexed to, uint256 indexed tokenId)"));
import { UNI, ZERO } from "../config";
import { amounts, sumUsd } from "../tokens";
import type { Ctx, Finding, ModuleResult } from "../types";

const M256 = (1n << 256n) - 1n;
const int24 = (v: bigint) => { const x = Number(v & 0xffffffn); return x >= 0x800000 ? x - 0x1000000 : x; };

export async function uniswap(ctx: Ctx): Promise<ModuleResult> {
  const w = ctx.wallet;
  const findings: Finding[] = [];
  const notes: string[] = [];

  // ---- v3 ----
  const [count] = await reads<bigint>([{ address: UNI.v3Npm, abi: uniV3Npm, functionName: "balanceOf", args: [w] }]);
  const n = Number(count ?? 0n);
  if (n > 0) {
    const ids = (await reads<bigint>(Array.from({ length: Math.min(n, 200) }, (_, i) => ({
      address: UNI.v3Npm, abi: uniV3Npm, functionName: "tokenOfOwnerByIndex", args: [w, BigInt(i)],
    })))).filter((x): x is bigint => x != null);
    const pos = await reads<any>(ids.map((id) => ({ address: UNI.v3Npm, abi: uniV3Npm, functionName: "positions", args: [id] })));
    // every position's collect() simulated as the owner: 50 per eth_simulateV1 request (each call in its own block,
    // so one failing position does not touch the others), instead of one round trip per position
    const collected = new Map<number, readonly [bigint, bigint]>();
    const chunks: number[][] = [];
    for (let s = 0; s < ids.length; s += 50) chunks.push(ids.slice(s, s + 50).map((_, k) => s + k));
    await Promise.all(chunks.map(async (idx) => {
      const data = idx.map((i) => encodeFunctionData({ abi: uniV3Npm, functionName: "collect", args: [{ tokenId: ids[i], recipient: w, amount0Max: maxUint128, amount1Max: maxUint128 }] }));
      const res: any = await withRetry(() => client.request({
        method: "eth_simulateV1" as any,
        params: [{ blockStateCalls: data.map((d) => ({ calls: [{ from: w, to: UNI.v3Npm, data: d }] })) }, "latest"] as any,
      })).catch(() => null);
      idx.forEach((i, k) => {
        const c = res?.[k]?.calls?.[0];
        if (!c || c.status !== "0x1") return;
        try { collected.set(i, decodeFunctionResult({ abi: uniV3Npm, functionName: "collect", data: c.returnData }) as readonly [bigint, bigint]); } catch { /* unexpected return */ }
      });
    }));
    for (let i = 0; i < ids.length; i++) {
      const p = pos[i];
      if (!p) continue;
      let got = collected.get(i);
      if (!got) {
        try {
          const sim = await withRetry(() => client.simulateContract({
            address: UNI.v3Npm, abi: uniV3Npm, functionName: "collect", account: w,
            args: [{ tokenId: ids[i], recipient: w, amount0Max: maxUint128, amount1Max: maxUint128 }],
          }));
          got = sim.result as any;
        } catch { notes.push(`v3 #${ids[i]} collect simulation failed`); continue; }
      }
      const g = got!;
      const rows = [{ token: p[2] as Address, raw: g[0] }, { token: p[3] as Address, raw: g[1] }].filter((r) => r.raw > 0n);
      if (!rows.length) continue;
      const a = await amounts(rows);
      const closed = p[7] === 0n;
      findings.push({
        kind: "uniswap_fees", title: closed ? "Tokens left in a closed Uniswap v3 position" : "Uniswap v3 fees",
        amounts: a, usd: sumUsd(a), status: "ready",
        action: `Collect from v3 position #${ids[i]}`, ref: { version: "v3", tokenId: ids[i].toString(), closed },
        data: [{ tokenId: ids[i].toString() }],
      });
    }
    if (n > 200) notes.push(`v3: only the first 200 of ${n} positions read`);
  }

  // ---- v4 ----
  const viaIndex = await nftIdsReceived(w, UNI.v4PositionManager);
  const pmLogs = viaIndex ? [] : await logsAll([TRANSFER, null, topicAddr(w)], UNI.v4PositionManager);
  const candidates = viaIndex ?? [...new Set(pmLogs.filter((l) => l.topics.length === 4).map((l) => BigInt(l.topics[3] as string)))];
  if (candidates.length) {
    const owners = await reads<Address>(candidates.map((id) => ({ address: UNI.v4PositionManager, abi: uniV4, functionName: "ownerOf", args: [id] })));
    const held = candidates.filter((_, i) => owners[i]?.toLowerCase() === w.toLowerCase()).slice(0, 200);
    const info = await reads<any>(held.map((id) => ({ address: UNI.v4PositionManager, abi: uniV4, functionName: "getPoolAndPositionInfo", args: [id] })));
    const pos = held.map((id, i) => {
      if (!info[i]) return null;
      const [key, packed] = info[i] as [any, bigint];
      const poolId = keccak256(encodeAbiParameters(
        [{ type: "address" }, { type: "address" }, { type: "uint24" }, { type: "int24" }, { type: "address" }],
        [key.currency0, key.currency1, key.fee, key.tickSpacing, key.hooks],
      ));
      return { id, key, poolId, tickLower: int24(packed >> 8n), tickUpper: int24(packed >> 32n) };
    }).filter((x): x is NonNullable<typeof x> => !!x);
    const res = await reads<any>(pos.flatMap((x) => [
      { address: UNI.v4StateView, abi: uniV4, functionName: "getPositionInfo", args: [x.poolId, UNI.v4PositionManager, x.tickLower, x.tickUpper, `0x${x.id.toString(16).padStart(64, "0")}`] },
      { address: UNI.v4StateView, abi: uniV4, functionName: "getFeeGrowthInside", args: [x.poolId, x.tickLower, x.tickUpper] },
    ]));
    for (let i = 0; i < pos.length; i++) {
      const x = pos[i], pi = res[2 * i], fg = res[2 * i + 1];
      if (!pi || !fg || pi[0] === 0n) continue;
      const owed = (now: bigint, last: bigint) => (((now - last) & M256) * pi[0]) >> 128n;
      const rows = [{ token: x.key.currency0 as Address, raw: owed(fg[0], pi[1]) }, { token: x.key.currency1 as Address, raw: owed(fg[1], pi[2]) }].filter((r) => r.raw > 0n);
      if (!rows.length) continue;
      const a = await amounts(rows);
      const hooked = x.key.hooks.toLowerCase() !== ZERO;
      findings.push({
        kind: "uniswap_fees", title: "Uniswap v4 fees", amounts: a, usd: sumUsd(a), status: hooked ? "estimate" : "ready",
        action: `Collect from v4 position #${x.id}`,
        detail: hooked ? "This pool uses a hook, which can change the final payout." : undefined,
        ref: { version: "v4", tokenId: x.id.toString(), hooks: hooked ? x.key.hooks : null },
        data: [{ tokenId: x.id.toString(), currency0: x.key.currency0, currency1: x.key.currency1 }],
      });
    }
    notes.push(`v4: ${held.length} positions held`);
  }
  return { findings: merge(findings), notes };
}

/** One row per Uniswap version: amounts of the same token are added up, position ids kept in ref. */
function merge(fs: Finding[]): Finding[] {
  const out: Finding[] = [];
  for (const version of ["v3", "v4"]) {
    const group = fs.filter((f) => f.ref?.version === version);
    if (group.length <= 1) { out.push(...group); continue; }
    const by = new Map<string, Finding["amounts"][number]>();
    for (const a of group.flatMap((f) => f.amounts)) {
      const cur = by.get(a.token);
      if (!cur) { by.set(a.token, { ...a }); continue; }
      cur.raw = (BigInt(cur.raw) + BigInt(a.raw)).toString();
      cur.amount += a.amount;
      cur.usd = cur.usd == null || a.usd == null ? null : Math.round((cur.usd + a.usd) * 100) / 100;
    }
    const amounts = [...by.values()].sort((a, b) => (b.usd ?? 0) - (a.usd ?? 0));
    const anyEstimate = group.some((f) => f.status === "estimate");
    out.push({
      kind: "uniswap_fees", title: `Uniswap ${version} fees · ${group.length} positions`, amounts, usd: sumUsd(amounts),
      status: anyEstimate ? "estimate" : "ready", action: `Collect from ${group.length} ${version} positions in one transaction`,
      detail: anyEstimate ? "Some pools use hooks, which can change the final payout." : undefined,
      ref: { version, tokenIds: group.map((f) => f.ref?.tokenId).join(",") },
      data: group.flatMap((f) => (f.data as unknown[]) ?? []),
    });
  }
  return out;
}
