// Live approvals: ERC-20 allowances, NFT approve-all, and Permit2 allowances.
// Found from the wallet's own Approval events, then confirmed against current onchain state.
import { maxUint256, parseAbiItem, toEventSelector, type Address } from "viem";
import { erc20, erc721, permit2 } from "../abis";
import { addrFromTopic, alchemy, client, logsAll, pool, reads, topicAddr, walletTxs } from "../chain";
import { ALCHEMY_LOGS, KNOWN_SPENDERS, UNI } from "../config";
import { metas } from "../tokens";
import type { Ctx, Finding, ModuleResult } from "../types";

const APPROVAL = toEventSelector(parseAbiItem("event Approval(address indexed owner, address indexed spender, uint256 value)"));
const FOR_ALL = toEventSelector(parseAbiItem("event ApprovalForAll(address indexed owner, address indexed operator, bool approved)"));
const P2_APPROVAL = toEventSelector(parseAbiItem("event Approval(address indexed owner, address indexed token, address indexed spender, uint160 amount, uint48 expiration)"));
const P2_PERMIT = toEventSelector(parseAbiItem("event Permit(address indexed owner, address indexed token, address indexed spender, uint160 amount, uint48 expiration, uint48 nonce)"));

export async function approvals(ctx: Ctx): Promise<ModuleResult> {
  const w = ctx.wallet;
  if (ctx.mode === "lite") return { findings: [], notes: ["skipped: approval history needs the indexed RPC (ALCHEMY_KEY)"] };
  const notes: string[] = [];
  // Approval events by owner across every token need wide address-less log queries (Alchemy paid plans). Otherwise:
  // ask Alchemy which ERC-20s the wallet has ever held and search each of those tokens' own Approval events.
  const byTokens = async (topic: `0x${string}`) => {
    if (ALCHEMY_LOGS) return logsAll([topic, topicAddr(w)]);
    const tokens: Address[] = [];
    let pageKey: string | undefined;
    for (let i = 0; i < 5; i++) {
      const r: any = await alchemy("alchemy_getTokenBalances", [w, "erc20", ...(pageKey ? [{ pageKey }] : [])]);
      for (const t of r?.tokenBalances ?? []) tokens.push(String(t.contractAddress).toLowerCase() as Address);
      pageKey = r?.pageKey; if (!pageKey) break;
    }
    const logs = await Promise.all(tokens.slice(0, 400).map((t) => logsAll([topic, topicAddr(w)], t)));
    return logs.flat();
  };
  // Fastest: the wallet's own approve / setApprovalForAll transactions from the explorer index (one or a few calls).
  const txs = ALCHEMY_LOGS ? null : await walletTxs(w);
  const fromTxs = (sels: string[]) => (txs ?? []).filter((t) => t.to && sels.includes(t.input.slice(0, 10)) && t.input.length >= 74)
    .map((t) => ({ address: t.to, topics: [null, null, `0x${"0".repeat(24)}${t.input.slice(34, 74)}`] }) as any);
  const [ap, all, p2a, p2p] = await Promise.all([
    txs ? Promise.resolve(fromTxs(["0x095ea7b3", "0x39509351"])) : byTokens(APPROVAL),
    ALCHEMY_LOGS ? logsAll([FOR_ALL, topicAddr(w)]) : Promise.resolve(txs ? fromTxs(["0xa22cb465"]) : []),
    logsAll([P2_APPROVAL, topicAddr(w)], UNI.permit2),
    logsAll([P2_PERMIT, topicAddr(w)], UNI.permit2),
  ]);
  if (txs) notes.push(`approvals found from ${txs.length} of this wallet's own transactions; approvals signed off-chain (permit) are not listed`);
  else if (!ALCHEMY_LOGS) notes.push("token approvals checked for every ERC-20 this wallet has held; NFT approve-all needs a wider log index");

  // unique (token, spender) pairs
  const erc = new Map<string, { token: Address; spender: Address }>();
  for (const l of ap) if (l.topics.length === 3) {
    const spender = addrFromTopic(l.topics[2])!;
    erc.set(`${l.address.toLowerCase()}:${spender}`, { token: l.address.toLowerCase() as Address, spender });
  }
  const nft = new Map<string, { token: Address; spender: Address }>();
  for (const l of all) { const s = addrFromTopic(l.topics[2])!; nft.set(`${l.address.toLowerCase()}:${s}`, { token: l.address.toLowerCase() as Address, spender: s }); }
  const p2 = new Map<string, { token: Address; spender: Address }>();
  for (const l of [...p2a, ...p2p]) {
    const token = addrFromTopic(l.topics[2])!, spender = addrFromTopic(l.topics[3])!;
    p2.set(`${token}:${spender}`, { token, spender });
  }

  const ercL = [...erc.values()], nftL = [...nft.values()], p2L = [...p2.values()];
  const [a1, a2, a3] = await Promise.all([
    reads<bigint>(ercL.map((x) => ({ address: x.token, abi: erc20, functionName: "allowance", args: [w, x.spender] }))),
    reads<boolean>(nftL.map((x) => ({ address: x.token, abi: erc721, functionName: "isApprovedForAll", args: [w, x.spender] }))),
    reads<any>(p2L.map((x) => ({ address: UNI.permit2, abi: permit2, functionName: "allowance", args: [w, x.token, x.spender] }))),
  ]);
  const now = Math.floor(Date.now() / 1000);
  type Live = { token: Address; spender: Address; type: "token" | "nft-all" | "permit2"; unlimited: boolean; amount?: bigint };
  const live: Live[] = [
    ...ercL.flatMap((x, i) => (a1[i] ?? 0n) > 0n ? [{ ...x, type: "token" as const, unlimited: (a1[i] as bigint) >= maxUint256 / 2n, amount: a1[i]! }] : []),
    ...nftL.flatMap((x, i) => a2[i] ? [{ ...x, type: "nft-all" as const, unlimited: true }] : []),
    ...p2L.flatMap((x, i) => a3[i] && a3[i][0] > 0n && Number(a3[i][1]) > now ? [{ ...x, type: "permit2" as const, unlimited: a3[i][0] >= (1n << 159n), amount: a3[i][0] }] : []),
  ];

  // spender type: known protocol, contract, or plain wallet (EOA)
  const spenders = [...new Set(live.map((l) => l.spender))];
  const codes = await pool(spenders, 6, (s) => client.getCode({ address: s }).catch(() => undefined));
  const isContract = new Map(spenders.map((s, i) => [s, !!codes[i] && codes[i] !== "0x"]));
  const m = await metas(live.filter((l) => l.type !== "nft-all").map((l) => l.token));

  const items = live.map((l) => {
    const known = KNOWN_SPENDERS[l.spender];
    const risk = known ? "low" : !isContract.get(l.spender) ? "high" : l.unlimited ? "medium" : "low";
    return { ...l, known, risk, symbol: m.get(l.token)?.symbol ?? null };
  }).sort((a, b) => ({ high: 0, medium: 1, low: 2 } as any)[a.risk] - ({ high: 0, medium: 1, low: 2 } as any)[b.risk]);

  const findings: Finding[] = [];
  const risky = items.filter((i) => i.risk !== "low");
  if (items.length) findings.push({
    kind: "approval",
    title: risky.length ? `${risky.length} risky approval${risky.length > 1 ? "s" : ""}` : `${items.length} active approval${items.length > 1 ? "s" : ""}`,
    amounts: [], usd: null, status: risky.length ? "review" : "info",
    action: risky.length ? "Revoke in the same transaction" : "Nothing urgent — revoke any you no longer use",
    detail: items.slice(0, 10).map((i) => `${i.symbol ?? i.token.slice(0, 10)} → ${i.known ?? (isContract.get(i.spender) ? "unknown contract" : "a wallet (EOA)")} ${i.spender.slice(0, 8)}…${i.unlimited ? " (unlimited)" : ""} [${i.risk}]`).join("; "),
    ref: { total: items.length, high: items.filter((i) => i.risk === "high").length, medium: items.filter((i) => i.risk === "medium").length },
    data: items.map((i) => ({ token: i.token, spender: i.spender, type: i.type, risk: i.risk, symbol: i.symbol, label: i.known ?? (isContract.get(i.spender) ? "Unknown contract" : "Wallet (EOA)"), unlimited: i.unlimited })),
  });
  return { findings, notes: [...notes, `${ap.length + all.length + p2a.length + p2p.length} approval events read`] };
}
