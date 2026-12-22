// Everything the wallet holds: tokens sorted into holding / dust / junk, WETH, and NFTs.
// Tokens are found from every Transfer into the wallet, then current balances are read onchain.
import { formatEther, formatUnits, parseAbi, type Address } from "viem";
import { erc20, ponsFactory } from "../abis";
import { airdroppedTokens, alchemy, alchemyNft, blockscoutRaw, pool, reads } from "../chain";
import { DUST_USD, PONS, UNI, USDG, WETH, ZERO } from "../config";
import { ethUsd, prices } from "../prices";
import { discover } from "./pons";
import quoteTokens from "../data/pons-quote-tokens.json";
import { amounts, metas, round } from "../tokens";
import type { Amount, Ctx, Finding, ModuleResult } from "../types";

const POSITION_NFTS = new Set([UNI.v3Npm.toLowerCase(), UNI.v4PositionManager.toLowerCase()]);
const SPAM_TEXT = /(https?:|www\.|\.com|\.io|\.xyz|\.org|t\.me|claim|reward|airdrop|visit|voucher|\$\s?\d)/i;

type Risk = { scam: boolean; reasons: string[] };

// Token risk flags barely change: keep them per server instance for 6 hours and ask GoPlus only for the rest,
// in batches of 20, a few batches at a time.
const riskMemo = new Map<string, { at: number; r: Risk | null }>();
async function goplus(tokens: string[]): Promise<Map<string, Risk>> {
  const out = new Map<string, Risk>();
  const want: string[] = [];
  for (const t of tokens.map((x) => x.toLowerCase())) {
    const m = riskMemo.get(t);
    if (m && Date.now() - m.at < 6 * 3600_000) { if (m.r) out.set(t, m.r); } else want.push(t);
  }
  const parts: string[][] = [];
  for (let i = 0; i < want.length; i += 20) parts.push(want.slice(i, i + 20));
  await pool(parts, 4, async (part) => {
    try {
      const r = await fetch(`https://api.gopluslabs.io/api/v1/token_security/4663?contract_addresses=${part.join(",")}`, { signal: AbortSignal.timeout(12_000) });
      const d: any = await r.json();
      for (const [t, v] of Object.entries<any>(d.result || {})) {
        const reasons = [
          v.is_honeypot === "1" && "honeypot",
          v.cannot_sell_all === "1" && "cannot sell",
          v.is_airdrop_scam === "1" && "airdrop scam",
          v.is_blacklisted === "1" && "blacklist",
          Number(v.sell_tax || 0) > 0.5 && "sell tax over 50%",
          v.fake_token === "1" && "fake token",
        ].filter(Boolean) as string[];
        out.set(t.toLowerCase(), { scam: reasons.length > 0, reasons });
        riskMemo.set(t.toLowerCase(), { at: Date.now(), r: { scam: reasons.length > 0, reasons } });
      }
      for (const t of part) if (!riskMemo.has(t)) riskMemo.set(t, { at: Date.now(), r: null }); // GoPlus knows nothing about it
    } catch { /* GoPlus optional */ }
  });
  if (riskMemo.size > 20000) riskMemo.clear();
  return out;
}

async function ponsCurvePrices(w: Address, xs: Amount[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (!xs.length) return out;
  // every Pons v2 factory: a token belongs to at most one of them
  const F = PONS.factories;
  const info = await reads<any>(xs.flatMap((x) => F.map((f) => ({ address: f, abi: ponsFactory, functionName: "getLaunchedToken", args: [x.token] }))));
  const onCurve = xs.map((x, i) => ({ x, l: F.map((_, j) => info[i * F.length + j]).find((l) => l?.exists) }))
    .filter((y) => y.l && Number(y.l.phase) === 0) as { x: Amount; l: any }[];
  const ethPx = await ethUsd();
  // Price = what selling the whole balance to the curve returns now. The curve is constant-product on its
  // getReserves() with fee and creator tax taken from the gross output (checked against simulated sells, exact
  // to the wei), so a batch of views replaces one storage read and one simulated sell per token.
  const r = await reads<any>(onCurve.flatMap(({ l }) => [
    { address: l.curve, abi: curveViews, functionName: "getReserves" },
    { address: l.curve, abi: curveViews, functionName: "feeBps" },
    { address: l.curve, abi: curveViews, functionName: "creatorTaxBps" },
    { address: l.curve, abi: curveViews, functionName: "readyToGraduate" },
  ]));
  const quotes: { x: Amount; quote: string; out: bigint }[] = [];
  onCurve.forEach(({ x, l }, i) => {
    const res = r[i * 4] as [bigint, bigint] | null, fee = r[i * 4 + 1] as bigint | null, tax = r[i * 4 + 2] as bigint | null, ready = r[i * 4 + 3];
    if (!res || fee == null || tax == null || ready !== false) return; // unknown curve, or closed to sells
    const [rq, rt] = res, amt = BigInt(x.raw);
    if (rq === 0n || rt + amt === 0n) return;
    const gross = (amt * rq) / (rt + amt);
    quotes.push({ x, quote: (l.pairToken as string).toLowerCase(), out: gross - (gross * fee) / 10_000n - (gross * tax) / 10_000n });
  });
  const qt = [...new Set(quotes.map((q) => q.quote).filter((q) => q !== ZERO))] as Address[];
  const [qPx, qMeta] = await Promise.all([prices(qt), metas(qt)]);
  for (const q of quotes) {
    if (q.quote === ZERO) { if (ethPx) out.set(q.x.token, round(Number(formatEther(q.out)) * ethPx)); continue; }
    const px = qPx.get(q.quote)?.usd, dec = qMeta.get(q.quote)?.decimals;
    if (px != null && dec != null) out.set(q.x.token, round(Number(formatUnits(q.out, dec)) * px));
  }
  return out;
}
const curveViews = parseAbi([
  "function getReserves() view returns (uint256, uint256)", "function feeBps() view returns (uint256)",
  "function creatorTaxBps() view returns (uint256)", "function readyToGraduate() view returns (bool)",
]);

/** ERC-20 contracts with a balance, from the explorer index (one call returns the whole list). Null if unavailable. */
async function explorerTokens(w: Address): Promise<Address[] | null> {
  try {
    const b = await blockscoutRaw(new URLSearchParams({ module: "account", action: "tokenlist", address: w }));
    if (!Array.isArray(b?.result)) return null;
    const out = new Set<string>();
    for (const t of b.result) if (/ERC-?20/i.test(String(t.type ?? "ERC-20")) && BigInt(t.balance || "0") > 0n) out.add(String(t.contractAddress).toLowerCase());
    return [...out] as Address[];
  } catch { return null; }
}

/** Token contracts the wallet may hold. Full mode asks Alchemy; lite mode checks a known list. */
async function candidates(ctx: Ctx): Promise<{ tokens: Address[]; complete: boolean }> {
  if (ctx.mode === "full") {
    const out: Address[] = [];
    let pageKey: string | undefined;
    try {
      for (let i = 0; i < 20; i++) {
        const r: any = await alchemy("alchemy_getTokenBalances", [ctx.wallet, "erc20", ...(pageKey ? [{ pageKey }] : [])]);
        for (const t of r.tokenBalances || []) if (BigInt(t.tokenBalance || "0x0") > 0n) out.push(t.contractAddress.toLowerCase());
        pageKey = r.pageKey;
        if (!pageKey) return { tokens: out, complete: true };
      }
      return { tokens: out, complete: false };
    } catch {
      // Alchemy's token index is sometimes unavailable: the explorer's token list has the same answer
      const list = await explorerTokens(ctx.wallet);
      if (list) return { tokens: [...new Set([...out, ...list])] as Address[], complete: true };
      if (out.length) return { tokens: out, complete: false };
    }
  }
  const { tokens: launches } = await discover(ctx.wallet);
  return { tokens: [...new Set([WETH, USDG, ...quoteTokens.map((q) => q.address), ...launches].map((t) => t.toLowerCase()))] as Address[], complete: false };
}

export async function wallet(ctx: Ctx): Promise<ModuleResult> {
  const w = ctx.wallet;
  const findings: Finding[] = [];
  const notes: string[] = [];

  // ---- ERC-20 ----
  const { tokens: list, complete } = await candidates(ctx);
  const bal = await reads<bigint>(list.map((t) => ({ address: t, abi: erc20, functionName: "balanceOf", args: [w] })));
  const held = list.map((t, i) => ({ token: t, raw: bal[i] ?? 0n })).filter((x) => x.raw > 0n);
  const a = await amounts(held);
  const meta = await metas(held.map((h) => h.token));
  const risk = await goplus(a.map((x) => x.token));

  // Pons tokens still on their bonding curve have no DEX price: price them by simulating a sell to the curve.
  const curveOut = await ponsCurvePrices(w, a.filter((x) => x.usd == null && !risk.get(x.token)?.scam));
  for (const x of a) { const c = curveOut.get(x.token); if (c != null) x.usd = c; }

  // priced tokens this wallet never bought or claimed: someone sent them (an airdrop). Quote tokens (WETH, USDG,
  // stock tokens) are left out: those usually arrive from an exchange or the Robinhood app, not as airdrops.
  const quotes = new Set([WETH, USDG, ...quoteTokens.map((q) => q.address)].map((t) => t.toLowerCase()));
  const gifted = await airdroppedTokens(w).catch(() => null);
  const air: Amount[] = [];
  const weth: Amount[] = [], dust: Amount[] = [], keep: Amount[] = [], junk: (Amount & { why: string })[] = [];
  for (const x of a) {
    const m = meta.get(x.token);
    const r = risk.get(x.token);
    const spam = SPAM_TEXT.test(`${m?.symbol} ${m?.name}`);
    if (x.token === WETH.toLowerCase()) weth.push(x);
    else if (gifted?.has(x.token.toLowerCase()) && !quotes.has(x.token.toLowerCase()) && !r?.scam && !spam && x.usd != null && x.usd >= 1) air.push(x);
    else if (r?.scam || spam) junk.push({ ...x, why: r?.scam ? r.reasons.join(", ") : "spam name" });
    else if (x.usd == null) junk.push({ ...x, why: "no market price" });
    else if (x.usd < 0.01) junk.push({ ...x, why: "worth less than a cent" }); // selling would cost more gas than it returns
    else if (x.usd < DUST_USD) dust.push(x);
    else keep.push(x);
  }
  if (weth.length) findings.push({
    kind: "weth", title: "Wrapped ETH", amounts: weth, usd: weth[0].usd, status: "ready",
    action: "Unwrap WETH to ETH",
  });
  if (air.length) findings.push({
    kind: "airdrop", title: `Airdropped to you · ${air.length} token${air.length > 1 ? "s" : ""}`, amounts: air.sort((p, q) => (q.usd ?? 0) - (p.usd ?? 0)),
    usd: round(air.reduce((s, x) => s + (x.usd ?? 0), 0)), status: "ready",
    action: "Sent to this wallet by someone else, never bought. Sell to ETH on the best route, or keep",
    detail: "Only tokens with a real market price and no honeypot or scam flags are listed here.",
  });
  if (dust.length) findings.push({
    kind: "dust", title: `${dust.length} small token balance${dust.length > 1 ? "s" : ""}`, amounts: dust,
    usd: round(dust.reduce((s, x) => s + (x.usd ?? 0), 0)), status: "ready",
    action: "Sell to ETH in one transaction (route checked before signing)",
    detail: `Each worth less than $${DUST_USD}.`,
  });
  if (keep.length) findings.push({
    kind: "holding", title: "Tokens you hold", amounts: keep, usd: round(keep.reduce((s, x) => s + (x.usd ?? 0), 0)), status: "info",
    action: "Kept as is — select any to sweep",
  });
  if (junk.length) findings.push({
    kind: "junk", title: `${junk.length} junk or unpriced token${junk.length > 1 ? "s" : ""}`, amounts: junk.map(({ why, ...x }) => x),
    usd: null, status: "review", action: "Burn (ETH reward for burns: soon)",
    detail: junk.slice(0, 8).map((j) => `${j.symbol}: ${j.why}`).join("; "),
    data: junk.map((j) => ({ token: j.token, why: j.why })),
  });
  notes.push(`${list.length} token contracts checked, ${held.length} with a balance${complete ? "" : " (known-token list only)"}`);

  // ---- NFTs (full mode) — Uniswap position NFTs are left to the Uniswap module ----
  if (ctx.mode === "full") {
    const nfts: { c: string; id: string; name: string; type: string; bal: string }[] = [];
    let pageKey = "";
    for (let i = 0; i < 10; i++) {
      const r: any = await alchemyNft(`getNFTsForOwner?owner=${w}&withMetadata=true&pageSize=100${pageKey ? `&pageKey=${pageKey}` : ""}`);
      for (const n of r.ownedNfts || []) {
        const c = String(n.contract?.address || n.contractAddress || "").toLowerCase();
        if (!POSITION_NFTS.has(c)) nfts.push({ c, id: String(n.tokenId), name: n.contract?.name || n.collection?.name || "", type: String(n.tokenType || n.contract?.tokenType || "ERC721"), bal: String(n.balance ?? "1") });
      }
      pageKey = r.pageKey || "";
      if (!pageKey) break;
    }
    if (nfts.length) {
      const cols = new Map<string, string>();
      for (const n of nfts) cols.set(n.c, n.name || cols.get(n.c) || `${n.c.slice(0, 10)}…`);
      findings.push({
        kind: "nft", title: `${nfts.length} NFT${nfts.length > 1 ? "s" : ""} in ${cols.size} collection${cols.size > 1 ? "s" : ""}`,
        amounts: [], usd: null, status: "review", action: "Burn unwanted NFTs (ETH reward for burns: soon)",
        detail: [...cols.values()].slice(0, 8).join(", "),
        ref: { count: nfts.length, collections: cols.size },
        data: nfts.slice(0, 300).map((n) => ({ contract: n.c, tokenId: n.id, name: n.name, type: n.type, balance: n.bal })),
      });
    }
  } else notes.push("NFTs skipped: needs the indexed RPC (ALCHEMY_KEY)");
  return { findings, notes };
}
