import { defineChain, type Address } from "viem";

export const robinhood = defineChain({
  id: 4663,
  name: "Robinhood Chain",
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: { default: { http: ["https://rpc.mainnet.chain.robinhood.com"] } },
  blockExplorers: { default: { name: "Blockscout", url: "https://robinhoodchain.blockscout.com" } },
  contracts: { multicall3: { address: "0xcA11bde05977b3631167028862bE2a173976CA11" } },
});

/** SweepRouter address, set once the contract is deployed. Until then the sweep and the claim fee are off. */
export const SWEEP_ROUTER = (process.env.NEXT_PUBLIC_SWEEP_ROUTER || "") as Address | "";
export const FEE_BPS = 50; // 0.5%

export const ADDR = {
  weth: "0x0bd7d308f8e1639fab988df18a8011f41eacad73",
  v3Npm: "0x73991a25c818bf1f1128deaab1492d45638de0d3",
  v4Pm: "0x58daec3116aae6d93017baaea7749052e8a04fa7",
  permit2: "0x000000000022D473030F116dDEE9F6B43aC78BA3",
  dead: "0x000000000000000000000000000000000000dEaD",
} as const satisfies Record<string, Address>;
