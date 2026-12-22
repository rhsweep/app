// Money the same address left on other chains: native ETH and well-known tokens on Ethereum, Base and Arbitrum.
// Read-only and shown for information: moving it means switching the wallet to that chain, so it is never part of
// a Robinhood Chain batch. Only priced balances worth $1 or more are shown, which keeps airdropped spam out.
import { createPublicClient, fallback, formatUnits, http, parseAbi, type Address } from "viem";
import { ALCHEMY_KEY } from "../config";
import type { Amount, Ctx, Finding, ModuleResult } from "../types";

const MULTICALL3 = "0xcA11bde05977b3631167028862bE2a173976CA11" as Address;
const NATIVE = "0x0000000000000000000000000000000000000000" as Address;
const MIN_USD = 1;

type Tok = [Address, string, number];
type Chain = { id: number; key: string; name: string; llama: string; alchemy: string; rpcs: string[]; explorer: string; logo: string; tokens: Tok[] };

export const OTHER_CHAINS: Chain[] = [
  {
    id: 1, key: "ethereum", name: "Ethereum", llama: "ethereum", alchemy: "eth-mainnet", logo: "eth",
    rpcs: ["https://ethereum-rpc.publicnode.com", "https://eth.drpc.org"], explorer: "https://etherscan.io/address/",
    tokens: [
      ["0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48", "USDC", 6], ["0xdAC17F958D2ee523a2206206994597C13D831ec7", "USDT", 6],
      ["0x6B175474E89094C44Da98b954EedeAC495271d0F", "DAI", 18], ["0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2", "WETH", 18],
      ["0x2260FAC5E5542a773Aa44fBCfeDf7C193bc2C599", "WBTC", 8], ["0xcbB7C0000aB88B473b1f5aFd9ef808440eed33Bf", "cbBTC", 8],
      ["0xae7ab96520DE3A18E5e111B5EaAb095312D7fE84", "stETH", 18], ["0x7f39C581F595B53c5cb19bD0b3f8dA6c935E2Ca0", "wstETH", 18],
      ["0x514910771AF9Ca656af840dff83E8264EcF986CA", "LINK", 18], ["0x1f9840a85d5aF5bf1D1762F925BDADdC4201F984", "UNI", 18],
      ["0x7Fc66500c84A76Ad7e9c93437bFc5Ac33E2DDaE9", "AAVE", 18], ["0x5A98FcBEA516Cf06857215779Fd812CA3beF1B32", "LDO", 18],
      ["0xC18360217D8F7Ab5e7c516566761Ea12Ce7F9D72", "ENS", 18], ["0x6982508145454Ce325dDbE47a25d4ec3d2311933", "PEPE", 18],
      ["0x95aD61b0a150d79219dCF64E1E6Cc01f0B64C4cE", "SHIB", 18], ["0x4c9EDD5852cd905f086C759E8383e09bff1E68B3", "USDe", 18],
      ["0x6c3ea9036406852006290770BEdFcAbA0e23A0e8", "PYUSD", 6], ["0xfAbA6f8e4a5E8Ab82F62fe7C39859FA577269BE3", "ONDO", 18],
      ["0xB50721BCf8d664c30412Cfbc6cf7a15145234ad1", "ARB", 18],
    ],
  },
  {
    id: 8453, key: "base", name: "Base", llama: "base", alchemy: "base-mainnet", logo: "base",
    rpcs: ["https://base-rpc.publicnode.com", "https://mainnet.base.org"], explorer: "https://basescan.org/address/",
    tokens: [
      ["0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", "USDC", 6], ["0x4200000000000000000000000000000000000006", "WETH", 18],
      ["0xcbB7C0000aB88B473b1f5aFd9ef808440eed33Bf", "cbBTC", 8], ["0x50c5725949A6F0c72E6C4a641F24049A917DB0Cb", "DAI", 18],
      ["0xd9aAEc86B65D86f6A7B5B1b0c42FFA531710b6CA", "USDbC", 6], ["0x2Ae3F1Ec7F1F5012CFEab0185bfc7aa3cf0DEc22", "cbETH", 18],
      ["0xc1CBa3fCea344f92D9239c08C0568f6F2F0ee452", "wstETH", 18], ["0x940181a94A35A4569E4529A3CDfB74e38FD98631", "AERO", 18],
      ["0x4ed4E862860beD51a9570b96d89aF5E1B0Efefed", "DEGEN", 18], ["0x532f27101965dd16442E59d40670FaF5eBB142E4", "BRETT", 18],
      ["0x0b3e328455c4059EEb9e3f84b5543F74E24e7E1b", "VIRTUAL", 18], ["0xAC1Bd2486aAf3B5C0fc3Fd868558b082a531B2B4", "TOSHI", 18],
    ],
  },
  {
    id: 42161, key: "arbitrum", name: "Arbitrum", llama: "arbitrum", alchemy: "arb-mainnet", logo: "arbitrum",
    rpcs: ["https://arbitrum-one-rpc.publicnode.com", "https://arb1.arbitrum.io/rpc"], explorer: "https://arbiscan.io/address/",
    tokens: [
      ["0xaf88d065e77c8cC2239327C5EDb3A432268e5831", "USDC", 6], ["0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9", "USDT", 6],
      ["0xFF970A61A04b1cA14834A43f5dE4533eBDDB5CC8", "USDC.e", 6], ["0x82aF49447D8a07e3bd95BD0d56f35241523fBab1", "WETH", 18],
      ["0x2f2a2543B76A4166549F7aaB2e75Bef0aefC5B0f", "WBTC", 8], ["0x912CE59144191C1204E64559FE8253a0e49E6548", "ARB", 18],
      ["0xDA10009cBd5D07dd0CeCc66161FC93D7c9000da1", "DAI", 18], ["0xfc5A1A6EB076a2C7aD06eD22C90d7E710E35ad0a", "GMX", 18],
      ["0x5979D7b546E38E414F7E9822514be443A4800529", "wstETH", 18],
    ],
  },
];

const mc = parseAbi([
  "function getEthBalance(address) view returns (uint256)",
  "function aggregate3((address target, bool allowFailure, bytes callData)[] calls) payable returns ((bool success, bytes returnData)[])",
]);
const erc20 = parseAbi(["function balanceOf(address) view returns (uint256)", "function symbol() view returns (string)", "function decimals() view returns (uint8)"]);
const clients = new Map<number, any>();
const clientFor = (c: Chain) => {
  if (!clients.has(c.id)) clients.set(c.id, createPublicClient({ transport: fallback(c.rpcs.map((u) => http(u, { timeout: 12_000, retryCount: 1 }))), batch: { multicall: { batchSize: 2048 } } }));
  return clients.get(c.id);
};

/** Extra tokens this address holds on a chain, from Alchemy's token-balance index (when the key covers that chain). */
async function alchemyTokens(c: Chain, wallet: Address): Promise<Address[]> {
  if (!ALCHEMY_KEY) return [];
  try {
    const r = await fetch(`https://${c.alchemy}.g.alchemy.com/v2/${ALCHEMY_KEY}`, {
      method: "POST", headers: { "content-type": "application/json" }, signal: AbortSignal.timeout(10_000),
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "alchemy_getTokenBalances", params: [wallet, "erc20"] }),
    });
    const d: any = await r.json();
    return (d?.result?.tokenBalances ?? []).filter((b: any) => b?.tokenBalance && BigInt(b.tokenBalance) > 0n).map((b: any) => b.contractAddress as Address).slice(0, 150);
  } catch { return []; }
}

async function llamaPrices(keys: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  for (let i = 0; i < keys.length; i += 80) {
    try {
      const r = await fetch(`https://coins.llama.fi/prices/current/${keys.slice(i, i + 80).join(",")}`, { signal: AbortSignal.timeout(10_000) });
      const d: any = await r.json();
      for (const [k, v] of Object.entries<any>(d.coins ?? {})) if ((v.confidence ?? 1) >= 0.9 && v.price > 0) out.set(k.toLowerCase(), v.price);
    } catch { /* unpriced: left out */ }
  }
  return out;
}

async function one(c: Chain, wallet: Address): Promise<Finding | null> {
  const cl = clientFor(c);
  const known = new Map(c.tokens.map(([a, s, d]) => [a.toLowerCase(), { s, d }]));
  const extra = (await alchemyTokens(c, wallet)).filter((a) => !known.has(a.toLowerCase()));
  const addrs = [...c.tokens.map(([a]) => a), ...extra];
  const [eth, ...bals] = await cl.multicall({
    contracts: [{ address: MULTICALL3, abi: mc, functionName: "getEthBalance", args: [wallet] }, ...addrs.map((a) => ({ address: a, abi: erc20, functionName: "balanceOf", args: [wallet] }))],
    allowFailure: true, multicallAddress: MULTICALL3,
  });
  const held = addrs.map((a, i) => ({ a, raw: bals[i]?.status === "success" ? (bals[i].result as bigint) : 0n })).filter((x) => x.raw > 0n);
  const ethRaw = eth?.status === "success" ? (eth.result as bigint) : 0n;
  if (!held.length && ethRaw === 0n) return null;
  // symbols and decimals for tokens outside the known list
  const unknown = held.filter((x) => !known.has(x.a.toLowerCase()));
  if (unknown.length) {
    const meta = await cl.multicall({ contracts: unknown.flatMap((x) => [{ address: x.a, abi: erc20, functionName: "symbol" }, { address: x.a, abi: erc20, functionName: "decimals" }]), allowFailure: true, multicallAddress: MULTICALL3 });
    unknown.forEach((x, i) => { const s = meta[2 * i], d = meta[2 * i + 1]; if (s?.status === "success" && d?.status === "success") known.set(x.a.toLowerCase(), { s: String(s.result).slice(0, 16), d: Number(d.result) }); });
  }
  const px = await llamaPrices(["coingecko:ethereum", ...held.map((x) => `${c.llama}:${x.a.toLowerCase()}`)]);
  const amounts: Amount[] = [];
  const ethUsd = px.get("coingecko:ethereum");
  if (ethRaw > 0n) { const amount = Number(formatUnits(ethRaw, 18)); amounts.push({ token: NATIVE, symbol: "ETH", decimals: 18, raw: ethRaw.toString(), amount, usd: ethUsd ? amount * ethUsd : null }); }
  for (const x of held) {
    const m = known.get(x.a.toLowerCase()); const p = px.get(`${c.llama}:${x.a.toLowerCase()}`);
    if (!m || !p) continue; // unpriced tokens on other chains are almost always spam
    const amount = Number(formatUnits(x.raw, m.d));
    amounts.push({ token: x.a, symbol: m.s, decimals: m.d, raw: x.raw.toString(), amount, usd: amount * p });
  }
  const shown = amounts.filter((a) => (a.usd ?? 0) >= MIN_USD).sort((a, b) => (b.usd ?? 0) - (a.usd ?? 0));
  if (!shown.length) return null;
  const usd = Math.round(shown.reduce((s, a) => s + (a.usd ?? 0), 0) * 100) / 100;
  return {
    kind: "other_chain", title: `On ${c.name}`, amounts: shown, usd, status: "info",
    action: `${shown.length === 1 ? shown[0].symbol : `${shown.length} balances`} on ${c.name}. Switch your wallet to ${c.name} to move it.`,
    ref: { chain: c.key, chainId: c.id, name: c.name, logo: c.logo, explorer: c.explorer + wallet },
  };
}

export async function otherChains(ctx: Ctx): Promise<ModuleResult> {
  const notes: string[] = [];
  const res = await Promise.all(OTHER_CHAINS.map((c) => Promise.race([
    one(c, ctx.wallet).catch((e) => { notes.push(`${c.key}: ${String(e?.shortMessage || e?.message || e).slice(0, 80)}`); return null; }),
    new Promise<null>((r) => setTimeout(() => { notes.push(`${c.key}: timed out`); r(null); }, 20_000)),
  ])));
  return { findings: res.filter(Boolean) as Finding[], notes };
}
