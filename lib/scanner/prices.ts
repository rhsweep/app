// USD prices: DefiLlama first (confidence-scored), then DexScreener pools with enough liquidity.
// A token with no trusted price is reported with usd = null, never guessed.
import type { Address } from "viem";
import { MIN_LIQUIDITY_USD, WETH } from "./config";
import { pool } from "./chain";

export type Price = { usd: number; source: "defillama" | "dexscreener"; liquidityUsd?: number };
const cache = new Map<string, { at: number; p: Price | null }>();
const TTL = 60_000;

async function getJson(url: string, ms = 12_000): Promise<any> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(url, { signal: ctl.signal, headers: { accept: "application/json" } });
    if (!r.ok) throw new Error(`${r.status} ${url.split("?")[0]}`);
    return await r.json();
  } finally { clearTimeout(t); }
}

export async function ethUsd(): Promise<number | null> {
  const p = await prices([WETH]);
  return p.get(WETH.toLowerCase())?.usd ?? null;
}

export async function prices(tokens: Address[]): Promise<Map<string, Price>> {
  const want = [...new Set(tokens.map((t) => t.toLowerCase()))];
  const out = new Map<string, Price>();
  const todo: string[] = [];
  for (const t of want) {
    const c = cache.get(t);
    if (c && Date.now() - c.at < TTL) { if (c.p) out.set(t, c.p); } else todo.push(t);
  }
  // A source that errors or times out is retried once; tokens it never answered for are not cached as
  // "no price", so a slow first call can't turn real dust into "unpriced" for the next minute.
  const unsure = new Set<string>();
  const again = async <T,>(f: () => Promise<T>) => { try { return await f(); } catch { await new Promise((r) => setTimeout(r, 400)); return f(); } };
  // DefiLlama: up to ~60 coins per call
  const llamaParts: string[][] = [];
  for (let i = 0; i < todo.length; i += 60) llamaParts.push(todo.slice(i, i + 60));
  await pool(llamaParts, 4, async (part) => {
    try {
      const d = await again(() => getJson(`https://coins.llama.fi/prices/current/${part.map((t) => `robinhood:${t}`).join(",")}`));
      for (const [k, v] of Object.entries<any>(d.coins || {})) {
        if (typeof v.price === "number" && (v.confidence ?? 1) >= 0.8) out.set(k.split(":")[1].toLowerCase(), { usd: v.price, source: "defillama" });
      }
    } catch (e) { console.warn("prices: defillama failed", String(e).slice(0, 160)); for (const t of part) unsure.add(t); /* fall through to DexScreener */ }
  });
  // DexScreener: up to 30 tokens per call; take the deepest pool where the token is the base
  const rest = todo.filter((t) => !out.has(t));
  const dexParts: string[][] = [];
  for (let i = 0; i < rest.length; i += 30) dexParts.push(rest.slice(i, i + 30));
  await pool(dexParts, 4, async (part) => {
    try {
      const pairs: any[] = await again(() => getJson(`https://api.dexscreener.com/tokens/v1/robinhood/${part.join(",")}`));
      const best = new Map<string, any>();
      for (const p of pairs || []) {
        const base = String(p.baseToken?.address || "").toLowerCase();
        const liq = Number(p.liquidity?.usd || 0);
        if (!part.includes(base) || !p.priceUsd || liq < MIN_LIQUIDITY_USD) continue;
        if (!best.has(base) || liq > Number(best.get(base).liquidity?.usd || 0)) best.set(base, p);
      }
      for (const [t, p] of best) out.set(t, { usd: Number(p.priceUsd), source: "dexscreener", liquidityUsd: Number(p.liquidity.usd) });
      for (const t of part) unsure.delete(t);
    } catch (e) { console.warn("prices: dexscreener failed", String(e).slice(0, 160)); for (const t of part) unsure.add(t); /* leave unpriced, uncached */ }
  });
  for (const t of todo) if (out.has(t) || !unsure.has(t)) cache.set(t, { at: Date.now(), p: out.get(t) ?? null });
  return out;
}
