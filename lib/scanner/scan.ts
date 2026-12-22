// One read-only scan of a wallet: no signature, no connection, nothing written onchain.
import { formatEther, getAddress, type Address } from "viem";
import { client, head, logStats, nftsReceived, rpcStats, walletTxs, withRetry } from "./chain";
import { ALCHEMY_KEY, CHAIN_ID } from "./config";
import { approvals } from "./modules/approvals";
import { bridge } from "./modules/bridge";
import { launchpads } from "./modules/launchpads";
import { pons } from "./modules/pons";
import { uniswap } from "./modules/uniswap";
import { wallet } from "./modules/wallet";
import { otherChains } from "./modules/otherChains";
import { lp, v2Positions } from "./modules/lp";
import { ethUsd } from "./prices";
import { round } from "./tokens";
import type { Coverage, Ctx, Finding, Report } from "./types";

const MODULES = { pons, launchpads, uniswap, wallet, approvals, bridge, otherChains, lp } as const;

export async function scan(input: string, onPartial?: (r: Report) => void): Promise<Report> {
  const address = getAddress(input) as Address;
  const mode = ALCHEMY_KEY ? "full" : "lite";
  // start the two shared explorer lookups right away; the modules that need them pick them up when they get there
  void walletTxs(address); void nftsReceived(address);
  const [block, eth, px] = await Promise.all([head(), withRetry(() => client.getBalance({ address })), ethUsd()]);
  const ctx: Ctx = { wallet: address, mode };
  const coverage: Coverage = {};

  const done: Finding[] = [];
  const pending = new Set(Object.keys(MODULES));
  await Promise.all(Object.entries(MODULES).map(async ([name, fn]) => {
    const s = Date.now();
    try {
      const r = await fn(ctx);
      coverage[name] = { ok: true, ms: Date.now() - s, notes: r.notes };
      done.push(...r.findings);
    } catch (e: any) {
      coverage[name] = { ok: false, ms: Date.now() - s, error: String(e?.shortMessage || e?.message || e).slice(0, 200) };
    }
    pending.delete(name);
    if (onPartial && pending.size) onPartial(build([...done], [...pending]));
  }));
  coverage.logs = { ok: true, ms: 0, notes: [`indexed ${logStats.index}, rpc ${logStats.rpc}, index errors ${logStats.indexErrors}`, `rpc calls ${rpcStats.calls}, 429s ${rpcStats.limited}, timeouts ${rpcStats.timeouts}, errors ${rpcStats.errors}, slowest ${rpcStats.slowest}ms`] };
  const final = await v2Positions(address, done).catch(() => done);
  return build(final, []);

  function build(findings: Finding[], still: string[]): Report {
  const sum = (f: Finding[]) => round(f.reduce((s, x) => s + (x.usd ?? 0), 0));
  // Ready claims, plus Pons fees the wallet can sweep and claim itself right now (an estimate until swept).
  const claimable = findings.filter((f) => (["pons_fees", "launchpad_fees", "uniswap_fees", "weth", "bridge"].includes(f.kind) && f.status === "ready")
    || (f.kind === "pons_unswept" && ((f.data as any)?.curves || (f.data as any)?.sweeps)));
  const sweepable = findings.filter((f) => f.kind === "dust");
  const estimate = findings.filter((f) => f.status === "estimate");

  return {
    address, chainId: CHAIN_ID, block: block.toString(), scannedAt: new Date().toISOString(), mode,
    ethUsd: px, ethBalance: Number(formatEther(eth)),
    totals: {
      claimableUsd: sum(claimable), sweepableUsd: sum(sweepable), estimateUsd: sum(estimate),
      unpricedItems: findings.filter((f) => f.kind !== "other_chain").flatMap((f) => f.amounts).filter((a) => a.usd == null).length,
      otherChainsUsd: sum(findings.filter((f) => f.kind === "other_chain")),
      lpUsd: sum(findings.filter((f) => f.kind === "lp_position")),
    },
    findings: findings.sort((a, b) => order(a) - order(b) || (b.usd ?? 0) - (a.usd ?? 0)),
    coverage: { ...coverage },
    ...(still.length ? { pending: still } : {}),
  };
  }
}

const ORDER = ["airdrop", "pons_fees", "launchpad_fees", "uniswap_fees", "lp_position", "bridge", "pons_unswept", "weth", "dust", "other_chain", "approval", "junk", "nft", "holding"];
const order = (f: Finding) => ORDER.indexOf(f.kind);
