import type { Address } from "viem";

export type Kind =
  | "pons_fees"        // ETH / tokens waiting in a Pons fee escrow — claimable now
  | "launchpad_fees"   // creator fees on hood.fun, Klik, Bankr, Trench — exact, from a simulated claim
  | "pons_unswept"     // creator fees still inside a Pons curve or v4 hook — estimate, needs a sweep first
  | "uniswap_fees"     // uncollected Uniswap v3 / v4 position fees (or tokens left in a closed position)
  | "weth"             // WETH that can be unwrapped to ETH
  | "dust"             // small token balances with a real price — can be sold to ETH
  | "holding"          // token balances worth keeping (shown, never touched by default)
  | "junk"             // no price or flagged as scam/spam — burn (ETH reward: soon)
  | "nft"              // NFTs held — burn (ETH reward: soon)
  | "approval"         // live token / NFT approvals
  | "bridge"           // withdrawals to Ethereum not finalized yet
  | "other_chain"      // balances the same address holds on Ethereum, Base, Arbitrum (shown, moved from that chain)
  | "lp_position"      // liquidity left in a Uniswap pool — can be withdrawn to the wallet
  | "airdrop";         // an airdrop allocation not claimed yet

export type Amount = { token: Address; symbol: string; decimals: number; raw: string; amount: number; usd: number | null };

export type Finding = {
  kind: Kind;
  title: string;
  amounts: Amount[];
  usd: number | null;
  status: "ready" | "estimate" | "waiting" | "review" | "info";
  action: string;          // what a claim / sweep would do, in plain words
  detail?: string;
  ref?: Record<string, string | number | boolean | null>;
  /** machine-readable details the app needs to build transactions */
  data?: unknown;
};

export type ModuleResult = { findings: Finding[]; notes?: string[] };
export type Coverage = Record<string, { ok: boolean; ms: number; error?: string; notes?: string[] }>;

export type Report = {
  address: Address;
  chainId: number;
  block: string;
  scannedAt: string;
  ethUsd: number | null;
  ethBalance: number;
  mode: "full" | "lite";
  totals: { claimableUsd: number; sweepableUsd: number; estimateUsd: number; unpricedItems: number; otherChainsUsd?: number; lpUsd?: number };
  findings: Finding[];
  coverage: Coverage;
  /** modules still running, while a scan is streamed (absent or empty when finished) */
  pending?: string[];
};

export type Ctx = {
  wallet: Address;
  /** full = indexed provider (Alchemy): every token, NFT and approval. lite = public RPC: known tokens only. */
  mode: "full" | "lite";
};
