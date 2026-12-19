// Token metadata + amount helpers shared by the modules.
import { formatUnits, type Address } from "viem";
import { erc20 } from "./abis";
import { reads } from "./chain";
import { WETH, ZERO } from "./config";
import { prices } from "./prices";
import type { Amount } from "./types";

export type Meta = { symbol: string; decimals: number; name: string };
const metaCache = new Map<string, Meta | null>();

export async function metas(tokens: Address[]): Promise<Map<string, Meta | null>> {
  const want = [...new Set(tokens.map((t) => t.toLowerCase()))].filter((t) => !metaCache.has(t) && t !== ZERO);
  if (want.length) {
    const r = await reads<any>(want.flatMap((t) => [
      { address: t as Address, abi: erc20, functionName: "decimals" },
      { address: t as Address, abi: erc20, functionName: "symbol" },
      { address: t as Address, abi: erc20, functionName: "name" },
    ]));
    want.forEach((t, i) => {
      const dec = r[i * 3], sym = r[i * 3 + 1], name = r[i * 3 + 2];
      metaCache.set(t, dec == null || Number(dec) > 36 ? null : { decimals: Number(dec), symbol: clean(sym) || "?", name: clean(name) || "" });
    });
  }
  const out = new Map<string, Meta | null>();
  for (const t of tokens) {
    const k = t.toLowerCase();
    out.set(k, k === ZERO ? { symbol: "ETH", decimals: 18, name: "Ether" } : metaCache.get(k) ?? null);
  }
  return out;
}

const clean = (s: unknown) => (typeof s === "string" ? s.replace(/[\u0000-\u001f]/g, "").trim().slice(0, 64) : "");

/** Build priced Amount rows; ETH (ZERO) is priced as WETH. Rows with unreadable decimals are dropped. */
export async function amounts(rows: { token: Address; raw: bigint }[]): Promise<Amount[]> {
  const m = await metas(rows.map((r) => r.token));
  const p = await prices(rows.map((r) => (r.token.toLowerCase() === ZERO ? WETH : r.token)));
  const out: Amount[] = [];
  for (const r of rows) {
    const k = r.token.toLowerCase();
    const meta = m.get(k);
    if (!meta) continue;
    const amount = Number(formatUnits(r.raw, meta.decimals));
    const px = p.get(k === ZERO ? WETH.toLowerCase() : k);
    out.push({ token: k as Address, symbol: meta.symbol, decimals: meta.decimals, raw: r.raw.toString(), amount, usd: px ? round(amount * px.usd) : null });
  }
  return out;
}

export const round = (x: number, d = 2) => Math.round(x * 10 ** d) / 10 ** d;
export const sumUsd = (a: Amount[]) => {
  const priced = a.filter((x) => x.usd != null);
  return priced.length ? round(priced.reduce((s, x) => s + (x.usd as number), 0)) : null;
};
