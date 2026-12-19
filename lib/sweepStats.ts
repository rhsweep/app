// Public RH Sweep numbers, read from the SweepRouter's own events (no database):
//   FeePaid(user, amount, tag)  — the 0.5% claim fee, so claimed value ≈ amount / 0.005
//   Swept(user, steps, skipped, ethOut, fee) — dust sold to ETH
import { formatEther, parseAbi, parseAbiItem, toEventSelector, type Address } from "viem";
import { SWEEP_ROUTER } from "./chain";
import { client, logsAll } from "./scanner/chain";
import { WETH } from "./scanner/config";
import { prices } from "./scanner/prices";

const FEE_PAID = parseAbiItem("event FeePaid(address indexed user, uint256 amount, bytes32 indexed tag)");
const SWEPT = parseAbiItem("event Swept(address indexed user, uint256 steps, uint256 skipped, uint256 ethOut, uint256 fee)");

export type SweepStats = {
  live: boolean; recoveredUsd: number; recoveredEth: number; wallets: number; batches: number; tokensSold: number;
  recent: { at: number; kind: "claim" | "sweep"; usd: number }[];
};

export async function sweepStats(): Promise<SweepStats> {
  const empty: SweepStats = { live: false, recoveredUsd: 0, recoveredEth: 0, wallets: 0, batches: 0, tokensSold: 0, recent: [] };
  if (!SWEEP_ROUTER) return empty;
  const router = SWEEP_ROUTER as Address;
  const [feeBps, fees, swept, px] = await Promise.all([
    client.readContract({ address: router, abi: parseAbi(["function feeBps() view returns (uint16)"]), functionName: "feeBps" }).catch(() => 50),
    logsAll([toEventSelector(FEE_PAID)], router),
    logsAll([toEventSelector(SWEPT)], router),
    prices([WETH]),
  ]);
  const ethUsd = px.get(WETH.toLowerCase())?.usd ?? 0;
  const bps = BigInt(Number(feeBps) || 50);
  const users = new Set<string>();
  const rows: { block: bigint; kind: "claim" | "sweep"; eth: bigint }[] = [];
  let eth = 0n, tokens = 0;
  for (const l of fees) {
    users.add(`0x${l.topics[1]!.slice(26)}`);
    const amount = BigInt(`0x${l.data.slice(2, 66)}`);
    const claimed = (amount * 10_000n) / bps;
    eth += claimed; rows.push({ block: l.blockNumber!, kind: "claim", eth: claimed });
  }
  for (const l of swept) {
    users.add(`0x${l.topics[1]!.slice(26)}`);
    const w = (i: number) => BigInt(`0x${l.data.slice(2 + i * 64, 66 + i * 64)}`);
    tokens += Number(w(0) - w(1));
    eth += w(2); rows.push({ block: l.blockNumber!, kind: "sweep", eth: w(2) });
  }
  rows.sort((a, b) => (b.block > a.block ? 1 : -1));
  const recent = await Promise.all(rows.slice(0, 8).map(async (r) => {
    const b = await client.getBlock({ blockNumber: r.block }).catch(() => null);
    return { at: Number(b?.timestamp ?? 0), kind: r.kind, usd: Math.round(Number(formatEther(r.eth)) * ethUsd * 100) / 100 };
  }));
  const recoveredEth = Number(formatEther(eth));
  return { live: true, recoveredEth, recoveredUsd: recoveredEth * ethUsd, wallets: users.size, batches: fees.length + swept.length, tokensSold: tokens, recent };
}

// ── per-wallet views (leaderboard, profile), from the same two events ──
export type SweepEvent = { user: string; block: bigint; tx: string; kind: "claim" | "sweep"; eth: number };
let memo: { at: number; rows: SweepEvent[]; ethUsd: number } | null = null;

export async function routerEvents(): Promise<{ rows: SweepEvent[]; ethUsd: number; live: boolean }> {
  if (!SWEEP_ROUTER) return { rows: [], ethUsd: 0, live: false };
  if (memo && Date.now() - memo.at < 120_000) return { ...memo, live: true };
  const router = SWEEP_ROUTER as Address;
  const [feeBps, fees, swept, px] = await Promise.all([
    client.readContract({ address: router, abi: parseAbi(["function feeBps() view returns (uint16)"]), functionName: "feeBps" }).catch(() => 50),
    logsAll([toEventSelector(FEE_PAID)], router),
    logsAll([toEventSelector(SWEPT)], router),
    prices([WETH]),
  ]);
  const bps = BigInt(Number(feeBps) || 50);
  const rows: SweepEvent[] = [];
  for (const l of fees) rows.push({ user: `0x${l.topics[1]!.slice(26)}`, block: l.blockNumber!, tx: l.transactionHash!, kind: "claim", eth: Number(formatEther((BigInt(`0x${l.data.slice(2, 66)}`) * 10_000n) / bps)) });
  for (const l of swept) rows.push({ user: `0x${l.topics[1]!.slice(26)}`, block: l.blockNumber!, tx: l.transactionHash!, kind: "sweep", eth: Number(formatEther(BigInt(`0x${l.data.slice(130, 194)}`))) });
  rows.sort((a, b) => (b.block > a.block ? 1 : -1));
  memo = { at: Date.now(), rows, ethUsd: px.get(WETH.toLowerCase())?.usd ?? 0 };
  return { ...memo, live: true };
}

export type Rank = { wallet: string; eth: number; usd: number; actions: number };
export async function leaderboard(limit = 100): Promise<{ live: boolean; ranks: Rank[]; totalEth: number; totalUsd: number; wallets: number; actions: number }> {
  const { rows, ethUsd, live } = await routerEvents();
  const by = new Map<string, Rank>();
  for (const r of rows) {
    const x = by.get(r.user) ?? { wallet: r.user, eth: 0, usd: 0, actions: 0 };
    x.eth += r.eth; x.actions += 1; x.usd = x.eth * ethUsd; by.set(r.user, x);
  }
  const ranks = [...by.values()].sort((a, b) => b.eth - a.eth);
  const totalEth = ranks.reduce((s, r) => s + r.eth, 0);
  return { live, ranks: ranks.slice(0, limit), totalEth, totalUsd: totalEth * ethUsd, wallets: ranks.length, actions: rows.length };
}

export async function profile(user: string) {
  const { rows, ethUsd, live } = await routerEvents();
  const mine = rows.filter((r) => r.user === user.toLowerCase());
  const eth = mine.reduce((s, r) => s + r.eth, 0);
  const blocks = await Promise.all(mine.slice(0, 20).map((r) => client.getBlock({ blockNumber: r.block }).then((b) => Number(b.timestamp)).catch(() => 0)));
  return { live, eth, usd: eth * ethUsd, actions: mine.length, history: mine.slice(0, 20).map((r, i) => ({ kind: r.kind, eth: r.eth, usd: r.eth * ethUsd, tx: r.tx, at: blocks[i] })) };
}
