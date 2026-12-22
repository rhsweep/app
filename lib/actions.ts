// Turns scan findings into wallet calls. Every call is sent from the user's own wallet.
import { decodeAbiParameters, encodeAbiParameters, encodeFunctionData, hexToBytes, maxUint128, parseAbi, parseEther, toFunctionSelector, toHex, type Address, type Hex } from "viem";
import { ADDR, FEE_BPS, SWEEP_ROUTER } from "./chain";
import type { Finding, Report } from "./scanner/types";

export type Call = { to: Address; data: Hex; value?: bigint };

const escrowAbi = parseAbi(["function claim()", "function claimToken(address token)"]);
const curveAbi = parseAbi(["function sweepFees(uint256 minOut)"]);
const npmAbi = parseAbi(["struct CollectParams { uint256 tokenId; address recipient; uint128 amount0Max; uint128 amount1Max; }", "function collect(CollectParams params) returns (uint256, uint256)", "struct DecreaseLiquidityParams { uint256 tokenId; uint128 liquidity; uint256 amount0Min; uint256 amount1Min; uint256 deadline; }", "function decreaseLiquidity(DecreaseLiquidityParams params) payable returns (uint256, uint256)"]);
const pairAbi = parseAbi(["function burn(address to) returns (uint256, uint256)"]);
const pmAbi = parseAbi(["function modifyLiquidities(bytes unlockData, uint256 deadline) payable"]);
const wethAbi = parseAbi(["function withdraw(uint256)"]);
const erc20 = parseAbi(["function approve(address,uint256) returns (bool)", "function transfer(address,uint256) returns (bool)"]);
const nft = parseAbi(["function setApprovalForAll(address,bool)", "function transferFrom(address,address,uint256)", "function safeTransferFrom(address,address,uint256,uint256,bytes)"]);
const permit2Abi = parseAbi(["function approve(address token, address spender, uint160 amount, uint48 expiration)"]);
export const routerAbi = parseAbi([
  "struct Step { address token; uint256 amount; uint8 venue; uint256 minOut; bytes commands; bytes[] inputs; address curve; }",
  "function sweep(Step[] steps, uint256 minTotalOut, uint256 deadline) returns (uint256)",
  "function payFee(bytes32 tag) payable",
]);

const deadline = () => BigInt(Math.floor(Date.now() / 1000) + 20 * 60);

/**
 * Calls for everything picked, in a safe order: curve sweeps first (they credit the escrow), then one
 * claim per escrow asset, then the rest. Dust is added separately (it needs a server-side plan).
 */
export function callsForAll(picked: Finding[], user: Address): Call[] {
  const sweeps: Call[] = [], rest: Call[] = [];
  const claims = new Map<string, { escrow: Address; eth: boolean; tokens: Set<string> }>();
  const addClaim = (escrow: Address, eth: boolean, tokens: string[]) => {
    const k = escrow.toLowerCase();
    const c = claims.get(k) ?? { escrow, eth: false, tokens: new Set<string>() };
    c.eth ||= eth;
    tokens.forEach((t) => c.tokens.add(t.toLowerCase()));
    claims.set(k, c);
  };
  const withdrawn = new Set(picked.filter((f) => f.kind === "lp_position").flatMap((f) => ((f.data as any)?.positions ?? [f.data]).map((p: any) => `${p?.version}:${p?.tokenId}`)));
  picked = picked.map((f) => f.kind !== "uniswap_fees" ? f : { ...f, data: ((f.data as any[]) ?? []).filter((p) => !withdrawn.has(`${p.currency0 === undefined ? "v3" : "v4"}:${p.tokenId}`)) });
  for (const f of picked) {
    const d: any = f.data;
    if (f.kind === "pons_fees") { if (d?.escrow) addClaim(d.escrow, !!d.eth, d.tokens ?? []); }
    else if (f.kind === "pons_unswept" && (d?.curves || d?.sweeps)) {
      for (const c of d.curves ?? []) sweeps.push({ to: c, data: encodeFunctionData({ abi: curveAbi, functionName: "sweepFees", args: [0n] }) });
      for (const x of d.sweeps ?? []) sweeps.push({ to: x.to, data: x.data });
      addClaim(d.escrow, (d.pairs as string[]).includes("0x0000000000000000000000000000000000000000"), (d.pairs as string[]).filter((p) => p !== "0x0000000000000000000000000000000000000000"));
    } else if (f.kind !== "dust" && f.kind !== "airdrop") rest.push(...callsFor(f, user));
  }
  const claimCalls: Call[] = [];
  for (const c of claims.values()) {
    if (c.eth) claimCalls.push({ to: c.escrow, data: encodeFunctionData({ abi: escrowAbi, functionName: "claim" }) });
    for (const t of c.tokens) claimCalls.push({ to: c.escrow, data: encodeFunctionData({ abi: escrowAbi, functionName: "claimToken", args: [t as Address] }) });
  }
  return [...sweeps, ...claimCalls, ...rest];
}

/** Calls for one finding (dust needs a plan from the server, see dustCalls). */
export function callsFor(f: Finding, user: Address): Call[] {
  const d: any = f.data;
  switch (f.kind) {
    case "pons_fees": {
      const out: Call[] = [];
      if (d?.eth) out.push({ to: d.escrow, data: encodeFunctionData({ abi: escrowAbi, functionName: "claim" }) });
      for (const t of d?.tokens ?? []) out.push({ to: d.escrow, data: encodeFunctionData({ abi: escrowAbi, functionName: "claimToken", args: [t] }) });
      return out;
    }
    case "uniswap_fees":
      return (d ?? []).map((p: any) => p.currency0 === undefined
        ? { to: ADDR.v3Npm, data: encodeFunctionData({ abi: npmAbi, functionName: "collect", args: [{ tokenId: BigInt(p.tokenId), recipient: user, amount0Max: maxUint128, amount1Max: maxUint128 }] }) }
        : { to: ADDR.v4Pm, data: encodeFunctionData({ abi: pmAbi, functionName: "modifyLiquidities", args: [v4Collect(BigInt(p.tokenId), p.currency0, p.currency1, user), deadline()] }) });
    case "launchpad_fees":
      return (d?.calls ?? []) as Call[];
    case "lp_position": {
      if (Array.isArray(d?.positions)) return d.positions.flatMap((p: any) => callsFor({ ...f, data: p }, user));
      if (d?.version === "v2") return [
        { to: d.pair, data: encodeFunctionData({ abi: erc20, functionName: "transfer", args: [d.pair, BigInt(d.raw)] }) },
        { to: d.pair, data: encodeFunctionData({ abi: pairAbi, functionName: "burn", args: [user] }) },
      ];
      if (d?.version === "v3") return [
        { to: ADDR.v3Npm, data: encodeFunctionData({ abi: npmAbi, functionName: "decreaseLiquidity", args: [{ tokenId: BigInt(d.tokenId), liquidity: BigInt(d.liquidity), amount0Min: BigInt(d.min0), amount1Min: BigInt(d.min1), deadline: deadline() }] }) },
        { to: ADDR.v3Npm, data: encodeFunctionData({ abi: npmAbi, functionName: "collect", args: [{ tokenId: BigInt(d.tokenId), recipient: user, amount0Max: maxUint128, amount1Max: maxUint128 }] }) },
      ];
      if (d?.version === "v4") return [{ to: ADDR.v4Pm, data: encodeFunctionData({ abi: pmAbi, functionName: "modifyLiquidities", args: [v4Withdraw(BigInt(d.tokenId), BigInt(d.liquidity), BigInt(d.min0), BigInt(d.min1), d.currency0, d.currency1, user), deadline()] }) }];
      return [];
    }
    case "weth":
      return f.amounts.map((a) => ({ to: ADDR.weth, data: encodeFunctionData({ abi: wethAbi, functionName: "withdraw", args: [BigInt(a.raw)] }) }));
    case "approval":
      return (d ?? []).filter((a: any) => a.risk !== "low").map((a: any) =>
        a.type === "token" ? { to: a.token, data: encodeFunctionData({ abi: erc20, functionName: "approve", args: [a.spender, 0n] }) }
        : a.type === "nft-all" ? { to: a.token, data: encodeFunctionData({ abi: nft, functionName: "setApprovalForAll", args: [a.spender, false] }) }
        : { to: ADDR.permit2, data: encodeFunctionData({ abi: permit2Abi, functionName: "approve", args: [a.token, a.spender, 0n, 0] }) });
    case "junk":
      return f.amounts.map((a) => ({ to: a.token, data: encodeFunctionData({ abi: erc20, functionName: "transfer", args: [ADDR.dead, BigInt(a.raw)] }) }));
    case "nft":
      return (d ?? []).map((n: any) => String(n.type).includes("1155")
        ? { to: n.contract, data: encodeFunctionData({ abi: nft, functionName: "safeTransferFrom", args: [user, ADDR.dead, BigInt(n.tokenId), BigInt(n.balance || 1), "0x"] }) }
        : { to: n.contract, data: encodeFunctionData({ abi: nft, functionName: "transferFrom", args: [user, ADDR.dead, BigInt(n.tokenId)] }) });
    default:
      return [];
  }
}

/** v4: DECREASE_LIQUIDITY by the whole position (principal and fees) then TAKE_PAIR to the owner. */
function v4Withdraw(tokenId: bigint, liquidity: bigint, min0: bigint, min1: bigint, c0: Address, c1: Address, to: Address): Hex {
  const dec = encodeAbiParameters([{ type: "uint256" }, { type: "uint256" }, { type: "uint128" }, { type: "uint128" }, { type: "bytes" }], [tokenId, liquidity, min0, min1, "0x"]);
  const take = encodeAbiParameters([{ type: "address" }, { type: "address" }, { type: "address" }], [c0, c1, to]);
  return encodeAbiParameters([{ type: "bytes" }, { type: "bytes[]" }], [toHex(new Uint8Array([0x01, 0x11])), [dec, take]]);
}

/** v4: DECREASE_LIQUIDITY by 0 (collects fees) then TAKE_PAIR to the owner. */
function v4Collect(tokenId: bigint, c0: Address, c1: Address, to: Address): Hex {
  const dec = encodeAbiParameters([{ type: "uint256" }, { type: "uint256" }, { type: "uint128" }, { type: "uint128" }, { type: "bytes" }], [tokenId, 0n, 0n, 0n, "0x"]);
  const take = encodeAbiParameters([{ type: "address" }, { type: "address" }, { type: "address" }], [c0, c1, to]);
  return encodeAbiParameters([{ type: "bytes" }, { type: "bytes[]" }], [toHex(new Uint8Array([0x01, 0x11])), [dec, take]]);
}

/** Sweep calls: exact approvals to the SweepRouter, then one sweep. `plan` comes from /api/plan. */
export function dustCalls(plan: { steps: any[]; minTotalOut: string }): Call[] {
  if (!SWEEP_ROUTER || !plan.steps.length) return [];
  const steps = plan.steps.map((s) => ({ ...s, amount: BigInt(s.amount), minOut: BigInt(s.minOut), venue: Number(s.venue) }));
  return [
    ...steps.map((s) => ({ to: s.token as Address, data: encodeFunctionData({ abi: erc20, functionName: "approve", args: [SWEEP_ROUTER as Address, s.amount] }) })),
    { to: SWEEP_ROUTER as Address, data: encodeFunctionData({ abi: routerAbi, functionName: "sweep", args: [steps, BigInt(plan.minTotalOut), deadline()] }) },
  ];
}

/** 0.5% of what a claim returns, paid in ETH in the same batch. Zero until the router is deployed. */
export function claimFee(report: Report, picked: Finding[]): { call: Call | null; eth: number } {
  const usd = picked.filter((f) => ["pons_fees", "launchpad_fees", "uniswap_fees", "pons_unswept", "lp_position"].includes(f.kind)).reduce((s, f) => s + (f.usd ?? 0), 0);
  if (!SWEEP_ROUTER || !report.ethUsd || usd <= 0) return { call: null, eth: 0 };
  const eth = (usd * FEE_BPS) / 10_000 / report.ethUsd;
  if (eth < 1e-7) return { call: null, eth: 0 };
  const value = parseEther(eth.toFixed(12));
  return { call: { to: SWEEP_ROUTER as Address, value, data: encodeFunctionData({ abi: routerAbi, functionName: "payFee", args: [toHex("claim", { size: 32 })] }) }, eth };
}

export const outboxAbi = parseAbi([
  "function executeTransaction(bytes32[] proof, uint256 index, address l2Sender, address to, uint256 l2Block, uint256 l1Block, uint256 l2Timestamp, uint256 value, bytes data)",
]);
/** Arguments for Outbox.executeTransaction on Ethereum, from a ready bridge finding. */
export function finalizeArgs(d: any) {
  return [d.proof, BigInt(d.index), d.l2Sender, d.to, BigInt(d.l2Block), BigInt(d.l1Block), BigInt(d.l2Timestamp), BigInt(d.value), d.data] as const;
}

// ------------------------------------------------------------------ last check before the wallet sees anything
// Some calls (launchpad claims, dust routes) come from the server's scan. Even if that response were tampered with,
// nothing here may hand the wallet's tokens or ETH to anyone: every call is checked on the device first.
const SEL = {
  approve: "0x095ea7b3", increaseAllowance: "0x39509351", setApprovalForAll: "0xa22cb465", transfer: "0xa9059cbb",
  transferFrom: "0x23b872dd", safeTransferFrom721: "0x42842e0e", safeTransferFrom721d: "0xb88d4fde", safeTransferFrom1155: "0xf242432a",
  safeBatchTransferFrom: "0x2eb2c2d6", permit: "0xd505accf",
  permit2Approve: toFunctionSelector("approve(address,address,uint160,uint48)"), wethWithdraw: toFunctionSelector("withdraw(uint256)"),
  npmCollect: toFunctionSelector("collect((uint256,address,uint128,uint128))"), pmModify: toFunctionSelector("modifyLiquidities(bytes,uint256)"),
  payFee: toFunctionSelector("payFee(bytes32)"),
  npmDecrease: toFunctionSelector("decreaseLiquidity((uint256,uint128,uint256,uint256,uint256))"), pairBurn: toFunctionSelector("burn(address)"),
} as const;
const word = (data: Hex, i: number) => BigInt(`0x${data.slice(10 + 64 * i, 74 + 64 * i) || "0"}`);
const addrAt = (data: Hex, i: number) => `0x${data.slice(10 + 64 * i + 24, 74 + 64 * i)}`.toLowerCase();

/** v4 unlock data: only DECREASE_LIQUIDITY (0x01) and TAKE_PAIR (0x11) actions, every TAKE_PAIR paying the wallet. */
function v4PaysOnlyTo(data: Hex, me: string): boolean {
  try {
    const [unlock] = decodeAbiParameters([{ type: "bytes" }, { type: "uint256" }], `0x${data.slice(10)}` as Hex);
    const [actions, params] = decodeAbiParameters([{ type: "bytes" }, { type: "bytes[]" }], unlock as Hex);
    const acts = Array.from(hexToBytes(actions as Hex));
    return acts.length === params.length && acts.every((a, i) => {
      if (a === 0x01) return true;
      if (a !== 0x11) return false;
      const [, , to] = decodeAbiParameters([{ type: "address" }, { type: "address" }, { type: "address" }], params[i] as Hex);
      return String(to).toLowerCase() === me;
    });
  } catch { return false; }
}

/** Throws if any call could move the wallet's assets anywhere but back to it, the burn address or the RH Sweep router. */
export function guardCalls(calls: Call[], user: Address): void {
  const router = (SWEEP_ROUTER || "").toLowerCase(), me = user.toLowerCase(), dead = ADDR.dead.toLowerCase();
  const routers = new Set(["0x8876789976decbfcbbbe364623c63652db8c0904", "0xcaf681a66d020601342297493863e78c959e5cb2"]); // Universal Router, v3 swap router
  const fail = (why: string) => { throw new Error(`Stopped before signing: ${why}. Nothing was sent.`); };
  for (const c of calls) {
    const to = c.to.toLowerCase(), sel = c.data.slice(0, 10).toLowerCase();
    if (c.value && c.value > 0n && !(to === router && sel === SEL.payFee)) fail("a call tried to send ETH");
    if (to === ADDR.permit2.toLowerCase() && !(sel === SEL.permit2Approve && word(c.data, 2) === 0n)) fail("an unexpected Permit2 call");
    if (routers.has(to)) fail("a direct swap-router call");
    if (to === ADDR.weth.toLowerCase() && sel !== SEL.wethWithdraw) fail("an unexpected WETH call");
    if (to === ADDR.v3Npm.toLowerCase() && !((sel === SEL.npmCollect && addrAt(c.data, 1) === me) || sel === SEL.npmDecrease)) fail("an unexpected position-manager call");
    if (to === ADDR.v4Pm.toLowerCase() && !(sel === SEL.pmModify && v4PaysOnlyTo(c.data, me))) fail("an unexpected v4 position call");
    if (sel === SEL.pairBurn && addrAt(c.data, 0) !== me) fail("an LP withdrawal to someone else");
    switch (sel) {
      case SEL.approve: if (!(addrAt(c.data, 0) === router || word(c.data, 1) === 0n)) fail("an approval to someone other than the RH Sweep router"); break;
      case SEL.increaseAllowance: case SEL.permit: case SEL.safeBatchTransferFrom: fail("an approval or batch transfer"); break;
      case SEL.setApprovalForAll: if (word(c.data, 1) !== 0n) fail("an NFT approval"); break;
      case SEL.transfer: {
        // the only allowed transfers: burning (to the dead address), or LP tokens sent to their own pair right
        // before that pair's burn(wallet), which is how a v2 withdrawal works without an approval
        const self = addrAt(c.data, 0) === to && calls.some((x) => x.to.toLowerCase() === to && x.data.slice(0, 10).toLowerCase() === SEL.pairBurn && addrAt(x.data, 0) === me);
        if (addrAt(c.data, 0) !== dead && !self) fail("a transfer to someone else");
        break;
      }
      case SEL.transferFrom: case SEL.safeTransferFrom721: case SEL.safeTransferFrom721d: case SEL.safeTransferFrom1155:
        if (to === router) break; // not used, but harmless: the router has no transferFrom
        if (addrAt(c.data, 0) !== me || addrAt(c.data, 1) !== dead) fail("a transfer to someone else"); break;
    }
  }
}
