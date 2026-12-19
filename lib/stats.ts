// Live homepage numbers: what sits unclaimed in the Pons v2 and v3 fee escrows right now (ETH + USDG + stock tokens).
import { erc20Abi, formatEther, formatUnits, type Address } from "viem";
import { client, reads } from "./scanner/chain";
import { PONS, USDG, WETH } from "./scanner/config";
import { prices } from "./scanner/prices";
import quoteTokens from "./scanner/data/pons-quote-tokens.json";

export type Stats = { usd: number; eth: number; usdg: number; tokensUsd: number; at: string };

export async function escrowStats(): Promise<Stats> {
  const escrows = PONS.escrows as Address[];
  const eth = (await Promise.all(escrows.map((e) => client.getBalance({ address: e })))).reduce((s, x) => s + x, 0n);
  const toks = quoteTokens.map((q) => q.address.toLowerCase() as Address).filter((t) => t !== WETH.toLowerCase());
  const dec = new Map(quoteTokens.map((q) => [q.address.toLowerCase(), q.decimals]));
  const calls = escrows.flatMap((e) => toks.map((t) => ({ address: t, abi: erc20Abi, functionName: "balanceOf", args: [e] })));
  let bals = await reads<bigint>(calls);
  for (let i = 0; i < 2 && bals.some((b) => b == null); i++) bals = await reads<bigint>(calls); // a busy RPC can drop single calls
  if (bals.some((b) => b == null)) throw new Error("escrow balance read failed");
  const per = new Map<string, bigint>();
  escrows.forEach((_, ei) => toks.forEach((t, ti) => per.set(t, (per.get(t) ?? 0n) + (bals[ei * toks.length + ti] ?? 0n))));
  const held = [...per].filter(([, v]) => v > 0n);
  const px = await prices([WETH, ...held.map(([t]) => t as Address)]);
  const ethUsd = px.get(WETH.toLowerCase())?.usd ?? 0;
  const usdgRaw = per.get(USDG.toLowerCase()) ?? 0n;
  let tokensUsd = 0;
  for (const [t, v] of held) {
    if (t === USDG.toLowerCase()) continue;
    const p = px.get(t)?.usd;
    if (p) tokensUsd += Number(formatUnits(v, dec.get(t) ?? 18)) * p;
  }
  const ethN = Number(formatEther(eth)), usdg = Number(formatUnits(usdgRaw, 6));
  return { usd: ethN * ethUsd + usdg * (px.get(USDG.toLowerCase())?.usd ?? 1) + tokensUsd, eth: ethN, usdg, tokensUsd, at: new Date().toISOString() };
}

export const compactUsd = (n: number) =>
  n >= 1e6 ? `$${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)}M` : n >= 1e3 ? `$${Math.round(n / 1e3)}K` : `$${Math.round(n)}`;
