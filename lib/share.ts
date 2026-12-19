// Shareable "I recovered $X" cards. The value is computed on the server from the actual transactions and
// signed (HMAC), so a share link cannot be edited to show a bigger number.
import { createHmac, randomBytes, timingSafeEqual } from "crypto";
import { decodeEventLog, formatEther, formatUnits, isAddress, isHash, parseAbiItem, type Address, type Hash } from "viem";
import { client } from "./scanner/chain";
import { PONS, WETH, ZERO } from "./scanner/config";
import { SWEEP_ROUTER } from "./chain";
import { prices } from "./scanner/prices";
import { metas } from "./scanner/tokens";

// A random per-instance fallback keeps local runs working; in production links must survive across instances, so it is required.
const SECRET = process.env.SHARE_SECRET || randomBytes(32).toString("hex");
export const shareReady = !!process.env.SHARE_SECRET || process.env.VERCEL_ENV !== "production";

/** k "f": what a scan found (not yet collected); s: the sources it came from, largest first. */
export type Card = { a: string; usd: number; n: number; t: number; k?: "f"; s?: string[] };

export function sign(card: Card): string {
  const body = Buffer.from(JSON.stringify(card)).toString("base64url");
  const mac = createHmac("sha256", SECRET).update(body).digest("base64url").slice(0, 22);
  return `${body}.${mac}`;
}

export function verify(token: string): Card | null {
  const [body, mac] = token.split(".");
  if (!body || !mac) return null;
  const want = createHmac("sha256", SECRET).update(body).digest("base64url").slice(0, 22);
  if (want.length !== mac.length || !timingSafeEqual(Buffer.from(want), Buffer.from(mac))) return null;
  try { return JSON.parse(Buffer.from(body, "base64url").toString()); } catch { return null; }
}

const TRANSFER = parseAbiItem("event Transfer(address indexed from, address indexed to, uint256 value)");
// ETH that a claim pays without a Transfer log: read from the paying contract's own event
const ETH_EVENTS = [
  parseAbiItem("event Claimed(address indexed recipient, uint256 amount)"),                                    // Pons fee escrow
  parseAbiItem("event CreatorFeesClaimed(address indexed token, address indexed creator, uint256 amount)"),    // hood.fun
  parseAbiItem("event Swept(address indexed user, uint256 steps, uint256 skipped, uint256 ethOut, uint256 fee)"), // SweepRouter
];
const ETH_EMITTERS = new Set([
  ...PONS.escrows.map((a) => a.toLowerCase()),
  "0x5fcc1df0dc020cf454e742e9a8ae2554c37a452c", "0x6a63d96ef77ae569fcb85934cf1bd1ec7fe9b33d", // hood.fun launchpads
  ...(SWEEP_ROUTER ? [SWEEP_ROUTER.toLowerCase()] : []),
]);
const WETH_WITHDRAWAL = parseAbiItem("event Withdrawal(address indexed src, uint256 wad)");

/**
 * Value (USD) that `txs` paid into `address`, counted conservatively: token transfers to the wallet,
 * plus ETH from Pons escrow claims, hood.fun claims and SweepRouter sweeps. Anything else is left out.
 */
export async function recovered(address: Address, txs: Hash[]): Promise<{ usd: number; items: number }> {
  const me = address.toLowerCase();
  const raw = new Map<string, bigint>();
  const add = (t: string, v: bigint) => raw.set(t, (raw.get(t) ?? 0n) + v);
  let items = 0;
  for (const h of txs.slice(0, 40)) {
    const rc = await client.getTransactionReceipt({ hash: h }).catch(() => null);
    if (!rc || rc.status !== "success" || rc.from.toLowerCase() !== me) continue;
    items++;
    for (const l of rc.logs) {
      try {
        const e = decodeEventLog({ abi: [TRANSFER], data: l.data, topics: l.topics as any, strict: true });
        if ((e.args as any).to.toLowerCase() === me && (e.args as any).from.toLowerCase() !== me) add(l.address.toLowerCase(), (e.args as any).value);
        continue;
      } catch { /* not an ERC-20 transfer */ }
      // ETH-paying events count only from the contracts that really pay out (a look-alike event from any other contract is ignored)
      if (ETH_EMITTERS.has(l.address.toLowerCase())) for (const ev of ETH_EVENTS) {
        try {
          const e: any = decodeEventLog({ abi: [ev], data: l.data, topics: l.topics as any, strict: true });
          const who = (e.args.recipient ?? e.args.creator ?? e.args.user).toLowerCase();
          if (who === me) add(ZERO, e.eventName === "Swept" ? e.args.ethOut - e.args.fee : e.args.amount);
        } catch { /* not this event */ }
      }
      try {
        const e: any = decodeEventLog({ abi: [WETH_WITHDRAWAL], data: l.data, topics: l.topics as any, strict: true });
        if (l.address.toLowerCase() === WETH.toLowerCase() && e.args.src.toLowerCase() === me) add(ZERO, e.args.wad);
      } catch { /* not a WETH unwrap */ }
    }
  }
  const tokens = [...raw.keys()].filter((t) => t !== ZERO) as Address[];
  const [px, m] = await Promise.all([prices([WETH, ...tokens]), metas(tokens)]);
  let usd = 0;
  for (const [t, v] of raw) {
    if (t === ZERO) { usd += Number(formatEther(v)) * (px.get(WETH.toLowerCase())?.usd ?? 0); continue; }
    const d = m.get(t)?.decimals, p = px.get(t)?.usd;
    if (d != null && p) usd += Number(formatUnits(v, d)) * p;
  }
  return { usd: Math.round(usd * 100) / 100, items };
}

export const validTxs = (xs: unknown): xs is Hash[] => Array.isArray(xs) && xs.length > 0 && xs.length <= 40 && xs.every((x) => typeof x === "string" && isHash(x));
export { isAddress };
